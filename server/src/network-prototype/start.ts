import { randomBytes, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import fastify, { type FastifyInstance, type RawServerBase } from 'fastify'
import { monitorDns } from './dns.js'
import { GuestAccessError, registerGuestRoutes } from './routes.js'
import type { GuestSession } from './service.js'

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

async function startGuest(directory: string, bundle: Bundle) {
  const file = (name: string) => readFile(join(directory, name), 'utf8')
  const settings = await file('settings.env').then(parseEnv).catch(() => null)
  if (!settings) return { status: { settings: 'missing' } }
  const { ADDRESS: address, HOSTNAME: hostname, PORT = '443' } = settings
  const port = Number(PORT)
  const privateAddress = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.0\.0\.1$)/
  const dnsName = /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i
  if (!address || !privateAddress.test(address) || !hostname || hostname.length > 253 || !dnsName.test(hostname)
    || !/^\d+$/.test(PORT) || port < 1 || port > 65535) {
    return {status: {settings: 'invalid'}}
  }
  const interfaces = Object.entries(networkInterfaces())
  const adapter = interfaces.find(([, entries]) =>
    entries?.some(entry => entry.address === address))?.[0]
  if (!adapter) return {status: {settings: 'no-adapter', address, port}}

  const guestUrl = new URL('https://' + hostname + ':' + port)
  const status = { settings: 'configured', address, adapter, port, guestUrl: guestUrl.origin }
  let guest
  try {
    const cert = await file('chain.pem')
    const leaf = new X509Certificate(cert)
    if (!leaf.checkHost(hostname, {subject: 'never', wildcards: false})
      || leaf.validFromDate > new Date() || leaf.validToDate <= new Date()) {
      return {status: {...status, certificate: 'invalid', listener: 'off'}}
    }
    guest = fastify({
      forceCloseConnections: true, https: {cert, key: await file('key.pem')},
      ajv: {customOptions: {removeAdditional: false, coerceTypes: false}},
    })
  } catch {
    return {status: {...status, certificate: 'invalid', listener: 'off'}}
  }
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
  serve(guest, bundle)
  const runId = randomBytes(3).toString('hex').toUpperCase()
  const counts = {devices: 0, remoteDevices: 0}
  const sessions = new Map<string, GuestSession>()
  const cookie = '__Host-bingo_trial='
  function sessionFor(header?: string) {
    const pair = header?.split(';').map(value => value.trim()).find(value => value.startsWith(cookie))
    return pair ? sessions.get(pair.slice(cookie.length)) : undefined
  }

  guest.addHook('onClose', async () => { sessions.clear() })
  guest.post('/api/connect', async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    let session = sessionFor(request.headers.cookie)
    if (!session) {
      const token = randomBytes(32).toString('base64url')
      session = {scope: randomBytes(16).toString('hex'), number: sessions.size + 1, remote: false, photos: new Map(), gallery: []}
      sessions.set(token, session)
      counts.devices = sessions.size
      reply.header('Set-Cookie', cookie + token + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400')
    }
    if (!session.remote && !interfaces.some(([, entries]) => entries?.some(entry => entry.address === request.ip))) {
      session.remote = true
      counts.remoteDevices++
    }
    reply.header('X-Trial-Scope', session.scope)
    return {runId}
  })
  const results = registerGuestRoutes(guest, directory, address, sessionFor)
  try {
    await guest.listen({host: address, port})
  } catch {
    await guest.close()
    return {status: {...status, certificate: 'valid', listener: 'bind-failed'}}
  }
  return {status: {...status, certificate: 'valid', listener: 'ready', runId}, guest, counts, results}
}

export async function startNetworkPrototype(options: { directory: string, host: Bundle, guest: Bundle }) {
  const {status, guest, counts, results} = await startGuest(options.directory, options.guest)
  const dashboard = fastify({forceCloseConnections: true})
  dashboard.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if ('http://' + request.headers.host !== origin) return reply.code(403).send({code: 'forbidden', requestId: request.id})
  })
  serve(dashboard, options.host)
  const dns = 'guestUrl' in status ? monitorDns(new URL(status.guestUrl).hostname, status.address) : undefined
  dashboard.addHook('onClose', async () => dns?.stop())
  dashboard.get('/api/status', async () => ({
    ...status, ...counts, results, ...dns?.status,
    networkReady: !!guest?.server.listening && 'certificate' in status && status.certificate === 'valid' && dns?.matches,
  }))
  dashboard.post('/api/recheck', async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send({code: 'forbidden', requestId: request.id})
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!dns) return reply.code(409).send({code: 'unavailable', requestId: request.id})
    dns.recheck()
    return reply.code(204).send()
  })
  const stop = async () => {
    await guest?.close()
    await dashboard.close()
  }
  dashboard.post('/api/stop', async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send({code: 'forbidden', requestId: request.id})
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    await guest?.close()
    reply.raw.once('finish', () => dashboard.close())
    return reply.code(204).send()
  })
  const origin = await dashboard.listen({host: '127.0.0.1', port: 0}).catch(async error => {
    await guest?.close()
    throw error
  })
  return {origin, stop}
}
