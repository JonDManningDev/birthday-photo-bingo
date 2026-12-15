import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Only preload into disposable launcher and setup processes. Never forward
// a request outside the fixture or record the authorization header.
globalThis.fetch = async (input, options) => {
  const request = new Request(input, options)
  const file = name => join(process.env.NETWORK_PROTOTYPE_DIR, name)
  const authorized = request.headers.get('authorization') === 'Bearer trial-only-credential'
  const body = request.method === 'PATCH' ? ' ' + await request.text() : ''
  appendFileSync(file('requests.txt'), request.method + ' ' + request.url + body + '\n')
  if (!authorized) return Response.json({success: false}, {status: 403})
  const {records, token, denied, wait, patch} = JSON.parse(readFileSync(file('provider.json'), 'utf8'))
  if (request.url.endsWith('/user/tokens/verify')) {
    return Response.json({success: true, result: token ?? {status: 'active', expires_on: '2099-01-01T00:00:00Z'}})
  }
  if (wait) await delay(wait)
  if (denied) return Response.json({success: false, errors: [{message: 'trial-only-credential'}]}, {status: denied})
  if (body) {
    if (patch?.deny) return Response.json({success: false, errors: [{message: 'trial-only-credential'}]}, {status: 403})
    if (patch?.wait) await delay(patch.wait, undefined, {signal: request.signal})
    const result = {...records[0], ...JSON.parse(body)}
    if (!patch?.skip) writeFileSync(file('provider.json'), JSON.stringify({
      records: [{...result, ...patch?.changes}], denied: patch?.unavailable ? 503 : undefined,
    }))
    if (patch?.lost) throw new DOMException('trial-only-credential', 'TimeoutError')
    return Response.json({success: true, result})
  }
  return Response.json({success: true, result_info: {total_count: records.length}, result: records})
}
