import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import https from 'node:https'
import net from 'node:net'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { disposableProject } from './disposable-project.mts'

test('the phone probe enables cross-origin PUT only for the configured app origin', async (t) => {
  const { env, run, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:storage')
  env.BINGO_PHONE_HOST = '127.0.0.1'
  env.BINGO_PHONE_APP_PORT = '24443'
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/local-services.mjs', 'phone-cors'], { env, stdio: 'inherit' })
  const endpoint = settings('services.env').S3_ENDPOINT + '/' + settings('storage.env').S3_BUCKET + '/checks/phone.bin'
  for (const origin of ['https://127.0.0.1:24443', 'https://example.invalid']) {
    const preflight = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' },
    })
    if (origin.endsWith(':24443')) {
      assert.ok(preflight.ok)
      assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
      assert.match(preflight.headers.get('access-control-allow-methods'), /PUT/i)
      assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i)
    } else {
      assert.notEqual(preflight.headers.get('access-control-allow-origin'), origin)
    }
  }
})

test('trusted HTTPS serves the app, health check and private file probe', async (t) => {
  const { env, run, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:setup')
  env.BINGO_PHONE_HOST = '127.0.0.1'
  const listeners = []
  try {
    for (const name of ['BINGO_PHONE_APP_PORT', 'BINGO_PHONE_STORAGE_PORT', 'BINGO_PHONE_CERT_PORT', 'PORT']) {
      const listener = net.createServer().listen(0, env.BINGO_PHONE_HOST)
      await once(listener, 'listening')
      listeners.push(listener)
      env[name] = String(listener.address().port)
    }
  } finally {
    await Promise.all(listeners.map((listener) => new Promise((resolve) => listener.close(resolve))))
  }
  execFileSync(process.execPath, ['scripts/local-services.mjs', 'phone-cors'], { env })
  const gateway = spawn(process.execPath, ['--import', 'tsx', 'scripts/local-phone.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    if (gateway.exitCode === null && gateway.signalCode === null) {
      const exit = once(gateway, 'exit')
      gateway.kill()
      await exit
    }
  })
  const lines = createInterface({ input: gateway.stdout })
  let ready = false
  for await (const line of lines) {
    if (line.startsWith('Phone probe ready')) {
      ready = true
      break
    }
  }
  assert.ok(ready, 'gateway exited before it was ready')
  const cert = await fetch('http://127.0.0.1:' + env.BINGO_PHONE_CERT_PORT + '/bingo-root.cer')
  assert.equal(cert.status, 200)
  const ca = new X509Certificate(await cert.bytes()).toString()
  const origin = 'https://127.0.0.1:' + env.BINGO_PHONE_APP_PORT
  function request(url, method = 'GET', headers = {}, body) {
    return new Promise((resolve, reject) => {
      const req = https.request(url, { method, ca, headers }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }))
        res.on('error', reject)
      })
      req.on('error', reject)
      req.end(body)
    })
  }
  assert.match((await request(origin)).text, /Birthday Photo Bingo/i)
  assert.deepEqual(JSON.parse((await request(origin + '/api/health')).text), { status: 'ok' })
  const game = await request(origin + '/api/games/current')
  assert.equal(game.status, 200)
  const {id: gameId} = JSON.parse(game.text)
  assert.deepEqual(JSON.parse((await request(origin + '/api/games/' + gameId + '/teams')).text), {
    teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true,
  })
  const { url, id } = JSON.parse((await request(origin + '/phone-check/begin', 'POST', { origin })).text)
  assert.equal(new URL(url).origin, 'https://127.0.0.1:' + env.BINGO_PHONE_STORAGE_PORT)
  const preflight = await request(url, 'OPTIONS', { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' })
  assert.equal(preflight.status, 200)
  assert.equal(preflight.headers['access-control-allow-origin'], origin)
  const bytes = 'Birthday Photo Bingo Wi-Fi check\n'
  assert.equal((await request(url, 'PUT', { origin, 'content-type': 'application/octet-stream' }, bytes)).status, 200)
  const result = await request(origin + '/phone-check/verify/' + id, 'POST', { origin })
  assert.deepEqual(JSON.parse(result.text), { bytes: 33, unsignedStatus: 403, matched: true })
  assert.equal((await request(url.split('?')[0])).status, 403)
})
