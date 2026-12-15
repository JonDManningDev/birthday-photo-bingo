import { randomBytes, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { parseEnv } from 'node:util'
import fastify, { type FastifyInstance, type RawServerBase } from 'fastify'
import { Move } from './move.js'
import { monitorDns } from './dns.js'
import { GuestAccessError, registerGuestRoutes } from './routes.js'
import { createNetworkScanner } from './networks.js'
import { createPhotoService, type GuestSession } from './service.js'
import type { Result } from './types.js'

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

async function configuration(directory: string) {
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

type Configuration = Extract<Awaited<ReturnType<typeof configuration>>, {settings: 'configured'}>

function createTrial(directory: string) {
  const runId = randomBytes(3).toString('hex').toUpperCase()
  const sessions = new Map<string, GuestSession>()
  const cookie = '__Host-bingo_trial='
  function sessionFor(header?: string) {
    const pair = header?.split(';').map(value => value.trim()).find(value => value.startsWith(cookie))
    return pair ? sessions.get(pair.slice(cookie.length)) : undefined
  }

  const photos = createPhotoService(directory)
  const results: Result[] = []
  return {runId, sessions, cookie, sessionFor, photos, results}
}

async function startGuest(trial: ReturnType<typeof createTrial>, move: Move,
  directory: string, bundle: Bundle, config: Configuration, chosen: {address: string, adapter: string},
  signal: AbortSignal, stillAvailable: () => Promise<boolean>) {
  const file = (name: string) => readFile(join(directory, name), {encoding: 'utf8', signal})
  const {address, adapter} = chosen
  const {port} = config
  const guestUrl = new URL(config.guestUrl)
  const hostname = guestUrl.hostname
  const status = {...config, address, adapter}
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
  serve(guest, bundle)
  const {runId, sessions, sessionFor, cookie} = trial
  const priorSessions = sessions.size
  const remote = new Set<GuestSession>()
  const listenerId = randomBytes(16).toString('hex')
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
    const peer = request.ip
    const local = peer.startsWith('127.') || peer === address
      || Object.values(networkInterfaces()).some(entries => entries?.some(entry => entry.address === peer))
    if (!local) {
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
    return {status: {...status, certificate: 'valid', listener: 'bind-failed'}}
  }
  return {status: {...status, certificate: 'valid', listener: 'ready'}, guest, remote}
}

export async function startNetworkPrototype(options: { directory: string, host: Bundle, guest: Bundle, loopback: boolean }) {
  const config = await configuration(options.directory)
  const shutdown = new AbortController()
  const scanNetworks = createNetworkScanner(options, shutdown.signal)
  let networks = config.settings === 'configured' ? await scanNetworks() : []
  let changed = false
  const trial = createTrial(options.directory)
  type Network = (typeof networks)[number]
  let selected: Network | undefined
  let approved: Network | undefined
  let recovery: 'disconnected' | 'changed' | 'restored' | 'address' | undefined
  let listener: Awaited<ReturnType<typeof startGuest>> | undefined
  let started = false
  let pending: Promise<void> | undefined
  let stopping = false
  const dashboard = fastify({forceCloseConnections: true, ajv: {customOptions: {removeAdditional: false, coerceTypes: false}}})
  dashboard.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if ('http://' + request.headers.host !== origin
      || ((request.method === 'POST' || request.headers.origin !== undefined) && request.headers.origin !== origin)) {
      return reply.code(403).send({code: 'forbidden', requestId: request.id})
    }
  })
  serve(dashboard, options.host)
  const moves: Move[] = []
  const aliases = new Map<string, string>()
  let dns: ReturnType<typeof monitorDns> | undefined
  function status() {
    const metric = Math.min(...networks.map(network => network.metric ?? Infinity))
    const preferred = networks.filter(network => network.metric === metric)
    const recommendation = networks.length === 1 ? networks[0] : preferred.length === 1 ? preferred[0] : undefined
    return {...config, ...listener?.status, changed, recovery, selection: selected?.id, runId: started ? trial.runId : undefined,
      devices: trial.sessions.size, remoteDevices: pending ? 0 : listener?.remote?.size ?? 0, results: trial.results,
      moves, ...dns?.status,
      networkReady: !pending && !!listener?.guest?.server.listening && listener.status.certificate === 'valid' && !!dns?.matches,
      networks: networks.map(({id, adapter, address}) => ({id, adapter, address, recommended: id === recommendation?.id}))}
  }
  dashboard.get('/api/status', async () => status())
  async function retire() {
    dns?.stop()
    dns = undefined
    selected = undefined
    const guest = listener?.guest
    listener = undefined
    await guest?.close()
  }
  function available(fresh: Network[], choice: Network) {
    return fresh.some(current => current.guid === choice.guid && current.adapter === choice.adapter
      && current.address === choice.address && current.profile === choice.profile)
  }
  async function activate(config: Configuration, chosen: Network, start: number, trigger: 'confirmation' | 'automatic') {
    selected = chosen
    const profile = chosen.profile || chosen.id
    const alias = aliases.get(profile) ?? ('ABCDEFGHIJKLMNOPQRSTUVWXYZ'[aliases.size] ?? 'N' + (aliases.size + 1))
    aliases.set(profile, alias)
    const move = new Move(start, moves.length + 1, alias, trigger, options.loopback)
    moves.push(move)
    dns = monitorDns(new URL(config.guestUrl).hostname, chosen.address, move)
    listener = await startGuest(trial, move, options.directory, options.guest, config, chosen, shutdown.signal, async () => {
      const fresh = await scanNetworks()
      if (stopping) return false
      if (available(fresh, chosen)) return true
      networks = fresh
      changed = true
      recovery = fresh.length ? 'changed' : 'disconnected'
      return false
    })
    if (!listener) return retire()
    move.listener = listener.status.listener
    move.certificate = listener.status.certificate
    if (listener.guest) move.listenerMs = move.elapsed()
    started ||= !!listener.guest
    if (listener.guest) approved = chosen
  }
  async function select(config: Configuration, chosen?: Network) {
    // A manual action supersedes the in-flight scan and takes its own snapshot.
    const start = performance.now()
    await scanning
    const fresh = await scanNetworks()
    if (stopping) return
    networks = fresh
    changed = Boolean(chosen && !available(fresh, chosen))
    if (!chosen || changed) {
      if (selected && !available(fresh, selected)) {
        recovery = fresh.length ? 'changed' : 'disconnected'
        await retire()
      }
      return
    }
    await retire()
    if (stopping) return
    approved = undefined
    recovery = undefined
    await activate(config, chosen, start, 'confirmation')
  }

  async function recover(config: Configuration, fresh: Network[], previous: Network) {
    const start = performance.now()
    const matches = fresh.filter(network => previous.profile?.trim() && previous.guid?.trim()
      && network.guid === previous.guid && network.profile === previous.profile)
    const reason = fresh.length ? 'changed' : 'disconnected'
    // Leave the host's proposal intact during review. Confirm always takes a fresh snapshot.
    if (!selected && matches.length !== 1 && recovery === reason) return
    networks = fresh
    changed = false
    recovery = reason
    await retire()
    const destination = matches[0]
    if (stopping || !destination || matches.length !== 1) return
    recovery = destination.address === previous.address ? 'restored' : 'address'
    await activate(config, destination, start, 'automatic')
  }
  let scanning: Promise<Network[]> | undefined
  const timer = setInterval(async () => {
    if (config.settings !== 'configured' || stopping || pending || scanning || !approved) return
    const previous = approved
    scanning = scanNetworks()
    const fresh = await scanning
    scanning = undefined
    if (stopping || pending) return
    if (selected && available(fresh, selected)) return
    pending = recover(config, fresh, previous)
    try {
      await pending
    } finally {
      pending = undefined
    }
  }, options.loopback ? 500 : 2000)
  dashboard.post<{Body: {id?: string}}>('/api/network/confirm', {
    schema: {body: {type: 'object', additionalProperties: false, properties: {id: {type: 'string'}}}},
  }, async (request, reply) => {
    const chosen = networks.find(network => network.id === request.body.id)
    const stale = request.body.id !== undefined ? !chosen : request.headers['x-network-selection'] !== selected?.id
    if (stale || config.settings !== 'configured' || pending || stopping) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    pending = select(config, chosen)
    try {
      await pending
    } finally {
      pending = undefined
    }
    return status()
  })
  async function closeGuest() {
    stopping = true
    shutdown.abort()
    clearInterval(timer)
    dns?.stop()
    await pending
    await retire()
    trial.sessions.clear()
    await trial.photos.close()
  }
  dashboard.post('/api/dns-saved', async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    const move = moves.at(-1)
    if (!dns || pending || stopping || request.headers['x-network-selection'] !== selected?.id
      || !move || move.manualSaveMs !== null) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    move.manualSaveMs = move.elapsed()
    dns.recheck('save')
    return reply.code(204).send()
  })
  dashboard.post('/api/recheck', async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!dns || pending || stopping || request.headers['x-network-selection'] !== selected?.id) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    dns.recheck()
    return reply.code(204).send()
  })
  const stop = async () => {
    await closeGuest()
    await dashboard.close()
  }
  dashboard.post('/api/stop', async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    await closeGuest()
    reply.raw.once('finish', () => dashboard.close())
    return reply.code(204).send()
  })
  const origin = await dashboard.listen({host: '127.0.0.1', port: 0})
  return {origin, stop}
}
