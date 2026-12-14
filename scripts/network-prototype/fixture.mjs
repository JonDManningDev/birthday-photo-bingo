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

export async function trialDirectory(t) {
  await mkdir('.local', {recursive: true})
  const directory = await mkdtemp(resolve('.local/network-test-'))
  t.after(() => rm(directory, {recursive: true, force: true}))
  return directory
}

export async function launch(t, directory) {
  const npm = process.env.npm_execpath ?? resolve(process.execPath, '../node_modules/npm/bin/npm-cli.js')
  const child = spawn(process.execPath, [npm, 'run', 'prototype:network', '--', '--no-open'], {
    env: {...process.env, NETWORK_PROTOTYPE_DIR: directory},
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  const lines = createInterface({ input: child.stdout })
  for await (const line of lines) {
    const origin = line.match(/^Dashboard: (http:\/\/127\.0\.0\.1:\d+)$/)?.[1]
    if (!origin) continue
    t.after(async () => {
      if (child.exitCode === null) {
        await fetch(origin + '/api/stop', {method: 'POST', headers: {origin}}).catch(() => {})
        await exited
      }
    })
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
  return {url: 'https://' + hostname + ':' + port, port, ca: await readFile(resolve(directory, 'chain.pem'))}
}

// Trust only this run's generated TLS key in this disposable Chrome process.
export async function trialBrowser(t, ca) {
  const key = new X509Certificate(ca).publicKey.export({type: 'spki', format: 'der'})
  const pin = createHash('sha256').update(key).digest('base64')
  const browser = await chromium.launch({channel: 'chrome', args: ['--ignore-certificate-errors-spki-list=' + pin]})
  t.after(() => browser.close())
  return browser
}
