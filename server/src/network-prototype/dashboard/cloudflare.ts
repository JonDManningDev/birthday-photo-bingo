import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'

type Credentials = {zone: string, hostname: string, token: string}
const identifier = /^[a-f0-9]{32}$/i

class AccessError extends Error {
  constructor(readonly state: 'expired' | 'unauthorized' | 'unexpected' | 'no-expiry') {
    super(state)
  }
}

// Only the fixed script appears on the command line. Transport bytes over
// private pipes to the built-in Windows PowerShell process.
function dpapi(operation: 'Protect' | 'Unprotect', input: Buffer, signal?: AbortSignal) {
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $result = [Security.Cryptography.ProtectedData]::${operation}($bytes, $null, 'CurrentUser')
    [Console]::Write([Convert]::ToBase64String($result))
  `
  return new Promise<Buffer>((resolve, reject) => {
    const shell = join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const child = execFile(shell, ['-NoProfile', '-NonInteractive', '-Command', script],
      {windowsHide: true, timeout: 10000, signal}, (error, output) => {
        if (error || !output) reject(new Error('Windows protection failed'))
        else resolve(Buffer.from(output, 'base64'))
      })
    child.stdin!.on('error', reject).end(input.toString('base64'))
  })
}

async function request<T>(token: string, path: string, signal: AbortSignal, address?: string) {
  const response = await fetch('https://api.cloudflare.com/client/v4/' + path, {
    headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'}, redirect: 'error', signal,
    ...(address && {method: 'PATCH', body: JSON.stringify({content: address})}),
  })
  if ([400, 401, 403].includes(response.status)) throw new AccessError('unauthorized')
  if (response.status === 404) throw new AccessError('unexpected')
  if (!response.ok) throw new Error('Access failed')
  const data = await response.json() as {success?: boolean, result?: T, result_info?: {total_count?: number}}
  if (data?.success !== true) throw new Error('Access failed')
  return data
}

async function inspect(credentials: Credentials, signal: AbortSignal) {
  const {zone, hostname, token} = credentials
  if (!identifier.test(zone) || !token) throw new AccessError('unauthorized')
  const {result} = await request<{status?: string, expires_on?: string}>(token, 'user/tokens/verify', signal)
  const expires = Date.parse(result?.expires_on ?? '')
  if (result?.status === 'expired' || expires <= Date.now()) throw new AccessError('expired')
  if (result?.status !== 'active') throw new AccessError('unauthorized')
  if (!Number.isFinite(expires)) throw new AccessError('no-expiry')
  const records = await request<Record<string, unknown>[]>(token, 'zones/' + zone + '/dns_records?type=A&name=' + hostname, signal)
  const record = records.result?.[0]
  if (records.result_info?.total_count !== 1 || !Array.isArray(records.result) || records.result.length !== 1
    || typeof record?.id !== 'string' || !identifier.test(record.id)
    || (record.zone_id !== undefined && record.zone_id !== zone)
    || record.name !== hostname || record.type !== 'A' || record.proxied !== false
    || record.ttl !== 60 || typeof record.content !== 'string' || !isIPv4(record.content)) throw new AccessError('unexpected')
  return {id: record.id, address: record.content, expires}
}

export function removeCloudflare(directory: string) {
  return rm(join(directory, 'cloudflare.dpapi'), {force: true})
}

export async function configureCloudflare(directory: string, credentials: Credentials) {
  if (process.platform !== 'win32') return 'unreadable'
  const file = join(directory, 'cloudflare.dpapi')
  const pending = file + '.' + randomUUID()
  try {
    const {id, expires} = await inspect(credentials, AbortSignal.timeout(8000))
    const protectedData = await dpapi('Protect', Buffer.from(JSON.stringify({...credentials, id, expires})))
    await writeFile(pending, protectedData, {flag: 'wx'})
    await rename(pending, file)
    return 'readable'
  } catch (error) {
    await rm(pending, {force: true})
    return error instanceof AccessError ? error.state : 'unavailable'
  }
}

export async function checkCloudflare(directory: string, hostname: string, signal: AbortSignal) {
  let credentials: Credentials & {id: string, expires: number}
  try {
    const bytes = await readFile(join(directory, 'cloudflare.dpapi'))
    credentials = JSON.parse((await dpapi('Unprotect', bytes, signal)).toString())
  } catch (error) {
    return {state: error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unreadable'} as const
  }
  try {
    if (credentials.hostname !== hostname) return {state: 'unexpected'} as const
    if (credentials.expires <= Date.now()) return {state: 'expired'} as const
    const record = await inspect(credentials, AbortSignal.any([signal, AbortSignal.timeout(8000)]))
    if (record.id !== credentials.id) return {state: 'unexpected'} as const
    const {zone, token, id} = credentials
    return {
      state: 'readable', address: record.address, pin: zone + '/' + id, expires: record.expires,
      async change(address: string) {
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(8000)])
        try {
          await request(token, 'zones/' + zone + '/dns_records/' + id, timeout, address)
          return 'accepted' as const
        } catch (error) {
          return error instanceof AccessError && error.state === 'unauthorized' ? 'denied' as const : 'uncertain' as const
        }
      },
    } as const
  } catch (error) {
    return {state: error instanceof AccessError ? error.state : 'unavailable'} as const
  }
}
