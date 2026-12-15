import { randomBytes, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { connect, createServer } from 'node:tls'
import { parseEnv } from 'node:util'
import fastify, { type FastifyInstance, type RawServerBase } from 'fastify'
import { registerProbeRoutes } from './probe-routes.js'
import type { Move } from './move.js'
import { createDashboardService } from './dashboard/service.js'
import { registerDashboardRoutes, GuestAccessError, registerGuestRoutes } from './routes.js'
import { createTrial, type GuestSession } from './service.js'
import type { Configuration } from './types.js'

type Bundle = Map<string, string | Uint8Array>

function serve<T extends RawServerBase>(app: FastifyInstance<T>, bundle: Bundle) {
  app.setNotFoundHandler((request, reply) => reply.code(404).send({code: 'not_found', requestId: request.id}))
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof GuestAccessError) {
      return reply.code(error.code === 'session_required' ? 401 : 404).send({code: error.code, requestId: request.id})
    }
    if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
      && error.statusCode >= 400 && error.statusCode < 500) {
      const status = error.statusCode
      const code = status === 413 ? 'request_too_large' : status === 415 ? 'unsupported_media_type' : 'invalid_request'
      return reply.code(status).send({code, requestId: request.id})
    }
    return reply.code(503).send({code: 'unavailable', requestId: request.id})
  })
  for (const [name, content] of bundle) {
    const type = name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript'
    app.get(name === 'index.html' ? '/' : '/' + name, (_, reply) => reply.type(type).send(content))
  }
}

export async function configuration(directory: string) {
  const settings = await readFile(join(directory, 'settings.env'), 'utf8').then(parseEnv).catch(() => null)
  if (!settings) return {settings: 'missing'} as const
  const { HOSTNAME: hostname, PORT = '443' } = settings
  const port = Number(PORT)
  const dnsName = /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i
  if (!hostname || hostname.length > 253 || !dnsName.test(hostname)
    || !/^\d+$/.test(PORT) || port < 1 || port > 65535) {
    return {settings: 'invalid'} as const
  }
  return {settings: 'configured', port, guestUrl: new URL('https://' + hostname + ':' + port).origin} as const
}

// Run Node's normal client chain and hostname checks on the exact key and
// chain to serve. This probe never binds the guest address or consults DNS.
async function verifyChain(https: {cert: string, key: string}, hostname: string, signal: AbortSignal) {
  const probe = createServer(https)
  const sockets = new Set<Duplex>()
  probe.on('connection', socket => sockets.add(socket))
  try {
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening', {signal})
    const address = probe.address()
    if (!address || typeof address === 'string') throw new Error('TLS probe unavailable')
    const client = connect({host: address.address, port: address.port, servername: hostname, rejectUnauthorized: true})
    sockets.add(client)
    await once(client, 'secureConnect', {signal: AbortSignal.any([signal, AbortSignal.timeout(5000)])})
  } finally {
    for (const socket of sockets) socket.destroy()
    probe.close()
  }
}

async function startGuest(trial: ReturnType<typeof createTrial>, move: Move,
  directory: string, bundle: Bundle, config: Configuration, chosen: {address: string, adapter: string},
  signal: AbortSignal, stillAvailable: () => Promise<boolean>, admit: () => Promise<boolean>) {
  const file = (name: string) => readFile(join(directory, name), {encoding: 'utf8', signal})
  const {address, adapter} = chosen
  const {port} = config
  const guestUrl = new URL(config.guestUrl)
  const hostname = guestUrl.hostname
  const status = {...config, address, adapter}
  let guest
  let expires: number
  try {
    const cert = await file('chain.pem')
    const leaf = new X509Certificate(cert)
    expires = Math.min(...Array.from(cert.matchAll(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g),
      ([pem]) => new X509Certificate(pem).validToDate.getTime()))
    if (!leaf.checkHost(hostname, {subject: 'never', wildcards: false})
      || leaf.validFromDate.getTime() > Date.now() || expires <= Date.now()) {
      return {status: {...status, certificate: 'invalid', listener: 'off'} as const}
    }
    const https = {cert, key: await file('key.pem')}
    await verifyChain(https, hostname, signal)
    guest = fastify({
      forceCloseConnections: true, https,
      ajv: {customOptions: {removeAdditional: false, coerceTypes: false}},
    })
  } catch {
    return {status: {...status, certificate: 'invalid', listener: 'off'} as const}
  }
  // Fastify can force-close HTTP requests, but an unfinished TLS handshake
  // also holds the address open. Retire those sockets with this listener.
  const sockets = new Set<Duplex>()
  let retiring = false
  guest.server.on('connection', socket => {
    if (retiring || signal.aborted) return socket.destroy()
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  guest.addHook('preClose', async () => {
    retiring = true
    for (const socket of sockets) socket.destroy()
  })
  guest.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (request.headers.host !== guestUrl.host) return reply.code(403).send({code: 'forbidden', requestId: request.id})
    if (request.routeOptions.url && request.method === 'POST' && request.headers.origin !== guestUrl.origin) {
      return reply.code(403).send({code: 'forbidden', requestId: request.id})
    }
    const scope = request.headers['x-trial-scope']
    if (scope && scope !== sessionFor(request.headers.cookie)?.scope) {
      return reply.code(401).send({code: 'session_required', requestId: request.id})
    }
  })
  guest.addHook('preHandler', async (request, reply) => {
    if (retiring || !await admit()) {
      reply.hijack()
      reply.raw.destroy()
    }
  })
  serve(guest, bundle)
  const {runId, sessions, sessionFor, cookie} = trial
  const priorSessions = sessions.size
  const remote = new Set<GuestSession>()
  const listenerId = randomBytes(16).toString('hex')
  function isRemote(peer: string) {
    return !peer.startsWith('127.') && peer !== address
      && !Object.values(networkInterfaces()).some(entries => entries?.some(entry => entry.address === peer))
  }
  registerProbeRoutes(guest, trial, move, listenerId, remote, isRemote)
  guest.post('/api/connect', async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    let session = sessionFor(request.headers.cookie)
    const fresh = !session
    if (!session) {
      const token = randomBytes(32).toString('base64url')
      session = {scope: randomBytes(16).toString('hex'), number: sessions.size + 1, photos: new Map(), gallery: []}
      sessions.set(token, session)
      reply.header('Set-Cookie', cookie + token + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400')
    }
    if (isRemote(request.ip)) {
      const saved = move.manualSaveMs
      const connected = session
      reply.raw.once('finish', () => {
        if (retiring || reply.statusCode !== 200) return
        remote.add(connected)
        if (saved === null) return
        if (fresh) move.freshMs ??= move.elapsed() - saved
        else if (connected.number <= priorSessions) move.returningMs ??= move.elapsed() - saved
      })
    }
    reply.header('X-Trial-Scope', session.scope)
    reply.header('X-Trial-Listener', listenerId)
    return {runId}
  })
  registerGuestRoutes(guest, trial, address, remote, listenerId, move.order)
  try {
    await guest.ready()
    // Certificate I/O and route setup can outlast the connection we checked.
    if (!await stillAvailable()) {
      await guest.close()
      return
    }
    signal.throwIfAborted()
    await guest.listen({host: address, port})
  } catch {
    await guest.close()
    return {status: {...status, certificate: 'valid', listener: 'bind-failed'} as const}
  }
  return {status: {...status, certificate: 'valid', listener: 'ready'} as const, remote, expires,
    guest: {close: () => guest.close(), listening: () => guest.server.listening}}
}

export async function startNetworkPrototype(options: { directory: string, host: Bundle, guest: Bundle, loopback: boolean }) {
  const config = await configuration(options.directory)
  const trial = createTrial(options.directory)
  const service = await createDashboardService(options, config, trial,
    (move, settings, chosen, signal, stillAvailable, admit) =>
      startGuest(trial, move, options.directory, options.guest, settings, chosen, signal, stillAvailable, admit))
  const dashboard = fastify({forceCloseConnections: true, ajv: {customOptions: {removeAdditional: false, coerceTypes: false}}})
  let origin: string
  async function stop() {
    await service.closeGuest()
    await dashboard.close()
  }
  try {
    dashboard.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if ('http://' + request.headers.host !== origin
        || ((request.method === 'POST' || request.headers.origin !== undefined) && request.headers.origin !== origin)) {
        return reply.code(403).send({code: 'forbidden', requestId: request.id})
      }
    })
    serve(dashboard, options.host)
    registerDashboardRoutes(dashboard, service)
    origin = await dashboard.listen({host: '127.0.0.1', port: 0})
    return {origin, stop}
  } catch (error) {
    await stop()
    throw error
  }
}
