import { request } from 'node:https'
import { createHash, X509Certificate } from 'node:crypto'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { createServer } from 'node:net'

// Test cleanup hooks run in registration order. Let the current launcher
// finish any Sharp writes and close its files before removing its directory.
const stopTrial = new WeakMap()

export async function trialDirectory(t) {
  await mkdir('.local', {recursive: true})
  const directory = await mkdtemp(resolve('.local/network-test-'))
  t.after(async () => {
    try {
      await stopTrial.get(t)?.()
    } finally {
      await rm(directory, {recursive: true, force: true, maxRetries: 3})
    }
  })
  return directory
}

export const home = {adapter: 'Wi-Fi', guid: 'wifi', address: '127.0.0.1', profile: 'A', interfaceType: 71,
  connected: true, physical: true, metric: 8}
export const venue = {...home, adapter: 'Ethernet', guid: 'wire', interfaceType: 6, address: '127.0.0.2', profile: 'Private venue'}

export async function moveToNetwork(directory, page, network) {
  await setNetworks(directory, [home, venue])
  await page.getByRole('button', {name: 'Change network'}).click()
  await page.getByRole('radio', {name: new RegExp(network.adapter)}).check()
  const checked = page.waitForResponse('**/api/cloudflare/check')
  await page.getByRole('button', {name: 'Confirm network'}).click()
  await checked
  await page.getByText(/Record readable/).waitFor()
}

export function setPageHidden(guest, hidden) {
  return guest.evaluate(value => {
    Object.defineProperty(globalThis.document, 'hidden', {configurable: true, value})
    globalThis.document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

export function dnsPublisher(directory) {
  const match = [home.address]
  return changes => writeFile(resolve(directory, 'dns.json'), JSON.stringify({host: match, a: match, b: match, ...changes}))
}

export function setNetworks(directory, networks) {
  return writeFile(resolve(directory, 'loopback.json'), JSON.stringify(networks))
}

export async function launch(t, directory, {confirm = true, env = {}} = {}) {
  if (!existsSync(resolve(directory, 'loopback.json'))) {
    await setNetworks(directory, [home])
  }
  const npm = process.env.npm_execpath ?? resolve(process.execPath, '../node_modules/npm/bin/npm-cli.js')
  const trust = resolve(directory, 'trust.pem')
  const child = spawn(process.execPath, [npm, 'run', 'prototype:network', '--', '--no-open'], {
    env: {...process.env, NODE_EXTRA_CA_CERTS: existsSync(trust) ? trust : '', ...env,
      NETWORK_PROTOTYPE_DIR: directory, NETWORK_PROTOTYPE_LOOPBACK: '1'},
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  const lines = createInterface({ input: child.stdout })
  for await (const line of lines) {
    const origin = line.match(/^Dashboard: (http:\/\/127\.0\.0\.1:\d+)$/)?.[1]
    if (!origin) continue
    stopTrial.set(t, async () => {
      if (child.exitCode === null) {
        await fetch(origin + '/api/stop', {method: 'POST', headers: {origin}}).catch(() => {})
        await exited
      }
    })
    if (confirm) {
      const status = await (await fetch(origin + '/api/status')).json()
      if (status.settings === 'configured') {
        const response = await fetch(origin + '/api/network/confirm', {
          method: 'POST', headers: {origin, 'content-type': 'application/json'},
          body: JSON.stringify({id: status.networks[0].id}),
        })
        assert.equal(response.status, 200)
      }
    }
    return {origin, exited}
  }
  assert.fail('Launch exited without a dashboard')
}

export async function configure(directory, hostname = 'localhost') {
  const gitOpenSSL = resolve(process.env.ProgramFiles ?? 'C:/Program Files', 'Git/usr/bin/openssl.exe')
  const executable = process.env.BINGO_OPENSSL ?? (existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl')
  execFileSync(executable, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=' + hostname, '-addext', 'subjectAltName=DNS:' + hostname,
    '-keyout', 'key.pem', '-out', 'chain.pem'], {cwd: directory, stdio: 'pipe'})

  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const {port} = probe.address()
  await new Promise(resolve => probe.close(resolve))
  await writeFile(resolve(directory, 'settings.env'), 'ADDRESS=127.0.0.1\nHOSTNAME=' + hostname + '\nPORT=' + port)
  const ca = await readFile(resolve(directory, 'chain.pem'))
  if (!existsSync(resolve(directory, 'trust.pem'))) await writeFile(resolve(directory, 'trust.pem'), ca)
  return {url: 'https://' + hostname + ':' + port, port, ca}
}

// Trust only this run's generated TLS key in this disposable Chrome process.
export async function trialBrowser(t, ca, target = home.address) {
  const key = new X509Certificate(ca).publicKey.export({type: 'spki', format: 'der'})
  const pin = createHash('sha256').update(key).digest('base64')
  const browser = await chromium.launch({channel: 'chrome', args: [
    '--ignore-certificate-errors-spki-list=' + pin, '--host-resolver-rules=MAP trial.example.test ' + target,
  ]})
  t.after(() => browser.close())
  return browser
}

export async function trial(t, options) {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  const {origin, exited} = await launch(t, directory, options)
  const send = trialRequests(url, ca)
  async function connect() {
    const {headers} = await send('/api/connect')
    return headers['set-cookie'][0].split(';')[0]
  }
  async function stop() {
    await fetch(origin + '/api/stop', {method: 'POST', headers: {origin}})
    await exited
  }
  return {directory, send, connect, stop, ca, url, origin, exited}
}

export function trialRequests(url, ca) {
  const listeners = new Map()
  return function send(path, cookie, body, method = body || path === '/api/connect' ? 'POST' : 'GET', address) {
    return new Promise((resolve, reject) => {
      const headers = {origin: url}
      if (cookie) headers.cookie = cookie
      if (path === '/api/results' && listeners.has(cookie)) headers['x-trial-listener'] = listeners.get(cookie)
      if (body) headers['content-type'] = Buffer.isBuffer(body) ? 'image/jpeg' : 'application/json'
      const target = new URL(path, url)
      headers.host = target.host
      if (address) target.hostname = address
      const req = request(target, {ca, method, headers, servername: new URL(url).hostname}, response => {
        if (path === '/api/connect' && response.statusCode === 200) {
          const session = response.headers['set-cookie']?.[0].split(';')[0] ?? cookie
          listeners.set(session, response.headers['x-trial-listener'])
        }
        const chunks = []
        response.on('data', chunk => chunks.push(chunk))
        response.on('end', () => resolve({
          status: response.statusCode, headers: response.headers, data: Buffer.concat(chunks),
        }))
      })
      req.on('error', reject)
      req.end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
    })
  }
}
