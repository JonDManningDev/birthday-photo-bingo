import { X509Certificate } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import fastify, { type FastifyInstance, type RawServerBase } from 'fastify'

type Bundle = Map<string, string | Uint8Array>

function serve<T extends RawServerBase>(app: FastifyInstance<T>, bundle: Bundle) {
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
  const adapter = Object.entries(networkInterfaces()).find(([, entries]) =>
    entries?.some(entry => entry.address === address))?.[0]
  if (!adapter) return {status: {settings: 'no-adapter', address, port}}

  const guestUrl = new URL('https://' + hostname + ':' + port)
  const dns = await lookup(hostname, {family: 4, all: true})
    .then(records => records.every(record => record.address === address) ? 'match' : 'mismatch')
    .catch(() => 'unavailable')
  const status = { settings: 'configured', address, adapter, port, guestUrl: guestUrl.origin, dns }
  let guest
  try {
    const cert = await file('chain.pem')
    const leaf = new X509Certificate(cert)
    if (!leaf.checkHost(hostname, {subject: 'never', wildcards: false})
      || leaf.validFromDate > new Date() || leaf.validToDate <= new Date()) {
      return {status: {...status, certificate: 'invalid', listener: 'off'}}
    }
    guest = fastify({https: {cert, key: await file('key.pem')}})
  } catch {
    return {status: {...status, certificate: 'invalid', listener: 'off'}}
  }
  guest.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (request.headers.host !== guestUrl.host) return reply.code(403).send()
  })
  serve(guest, bundle)
  try {
    await guest.listen({host: address, port})
  } catch {
    await guest.close()
    return {status: {...status, certificate: 'valid', listener: 'bind-failed'}}
  }
  return { status: {...status, certificate: 'valid', listener: 'ready'}, guest }
}

export async function startNetworkPrototype(options: { directory: string, host: Bundle, guest: Bundle }) {
  const {status, guest} = await startGuest(options.directory, options.guest)
  const dashboard = fastify()
  dashboard.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if ('http://' + request.headers.host !== origin) return reply.code(403).send()
  })
  serve(dashboard, options.host)
  dashboard.get('/api/status', async () => status)
  const stop = async () => {
    await guest?.close()
    await dashboard.close()
  }
  dashboard.post('/api/stop', async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send()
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
