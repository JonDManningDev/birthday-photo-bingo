import { readFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { localProjectName, root } from './local-compose.mts'

export function phoneSettings(env) {
  const host = env.BINGO_PHONE_HOST
  if (!isIPv4(host) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1$)/.test(host)) {
    throw new Error('Set BINGO_PHONE_HOST to the private IPv4 address of your home-network adapter.')
  }
  const port = (name, fallback) => {
    const value = Number(env[name] ?? fallback)
    if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error('Invalid port for ' + name)
    return value
  }
  const appPort = port('BINGO_PHONE_APP_PORT', 24443)
  const storagePort = port('BINGO_PHONE_STORAGE_PORT', 24444)
  const certificatePort = port('BINGO_PHONE_CERT_PORT', 24442)
  const apiPort = port('PORT', 24445)
  const directory = join(root, '.local', localProjectName(env))
  const settings = (file) => parseEnv(readFileSync(join(directory, file), 'utf8'))
  const appOrigin = new URL('https://' + host + ':' + appPort).origin
  const storage = {
    ...settings('services.env'), ...settings('storage.env'),
    S3_SIGNING_ENDPOINT: new URL('https://' + host + ':' + storagePort).origin,
  }
  const localEndpoint = new URL(storage.S3_ENDPOINT)
  if (localEndpoint.protocol !== 'http:' || localEndpoint.hostname !== '127.0.0.1') {
    throw new Error('The phone gateway requires a loopback Garage S3 endpoint.')
  }
  return { host, directory, appOrigin, appPort, storagePort, certificatePort, apiPort, storage }
}
