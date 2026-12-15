import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { configure, dnsPublisher, launch, trialBrowser, trialDirectory, trialRequests } from './fixture.mjs'

const zone = 'a'.repeat(32)
const record = {id: 'b'.repeat(32), name: 'trial.example.test', type: 'A', proxied: false, ttl: 60, content: '192.168.1.21'}
const base = 'https://api.cloudflare.com/client/v4'
const reads = 'GET ' + base + '/user/tokens/verify\nGET ' + base + '/zones/' + zone + '/dns_records?type=A&name=trial.example.test\n'
const env = {NODE_OPTIONS: ['isolated-cloudflare.mjs', 'isolated-dns.mjs']
  .map(name => '--import=' + new URL(name, import.meta.url).href).join(' ')}
const windows = {skip: process.platform !== 'win32'}

function checkPrivate(output) {
  for (const value of ['trial-only-credential', zone, record.id]) assert.ok(!output.includes(value))
}

function provider(directory, changes = {}) {
  return writeFile(join(directory, 'provider.json'), JSON.stringify({records: [record], ...changes}))
}

function setup(directory, expected = 0, remove = false) {
  const npm = process.env.npm_execpath ?? resolve(process.execPath, '../node_modules/npm/bin/npm-cli.js')
  const args = [npm, 'run', 'prototype:cloudflare']
  if (remove) args.push('--', 'remove')
  const child = spawnSync(process.execPath, args, {
    env: {...process.env, ...env, NETWORK_PROTOTYPE_DIR: directory},
    input: remove ? '' : zone + '\ntrial-only-credential\n', encoding: 'utf8', timeout: 20000,
  })
  const output = child.stdout + child.stderr
  checkPrivate(output)
  assert.equal(child.status, expected, output)
  return output
}

test('Windows setup reads one trial record and saves only protected configuration', windows, async t => {
  const directory = await trialDirectory(t)
  await configure(directory, record.name)
  await provider(directory)
  setup(directory)
  assert.equal(await readFile(join(directory, 'requests.txt'), 'utf8'), reads)
  checkPrivate(await readFile(join(directory, 'cloudflare.dpapi')))
})

test('the loopback dashboard can verify the protected record without exposing credentials', windows, async t => {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory, record.name)
  await dnsPublisher(directory)({})
  await provider(directory)
  setup(directory)
  const {origin} = await launch(t, directory, {env})
  const path = '/api/cloudflare/check'
  const check = (headers, body) => fetch(origin + path, {method: 'POST', headers, body})
  const send = trialRequests(url, ca)
  assert.equal((await send(path, undefined, undefined, 'POST', '127.0.0.1')).status, 404)
  assert.equal((await check({origin: url})).status, 403)
  assert.equal((await check({origin}, 'target')).status, 400)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  page.setDefaultTimeout(8000)
  const checked = page.waitForResponse('**' + path)
  await page.goto(origin)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  assert.deepEqual(await (await checked).json(), {state: 'readable', address: record.content})
  await page.getByText(/Record readable.*192\.168\.1\.21.*Write permission unverified/).waitFor()
  checkPrivate(await page.content())
  checkPrivate(await (await fetch(origin + '/api/status')).text())
  assert.equal(await readFile(join(directory, 'requests.txt'), 'utf8'), reads.repeat(2))
  const download = page.waitForEvent('download')
  await page.getByRole('button', {name: 'Save results'}).click()
  const evidence = await readFile(await (await download).path(), 'utf8')
  checkPrivate(evidence)
  assert.ok(!evidence.includes(record.content))
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText(/Registro accesible.*192\.168\.1\.21/).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('failed replacement keeps the original pin and the host can recover after errors', windows, async t => {
  const directory = await trialDirectory(t)
  const {ca} = await configure(directory, record.name)
  await dnsPublisher(directory)({})
  await provider(directory)
  setup(directory)
  await provider(directory, {token: {status: 'expired'}})
  assert.match(setup(directory, 1), /expired/i)
  const {origin, exited} = await launch(t, directory, {env})
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  page.setDefaultTimeout(7000)
  await page.goto(origin)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  await page.getByText(/Token expired/).waitFor()
  const button = page.getByRole('button', {name: 'Check access'})
  const top = () => button.evaluate(el => el.getBoundingClientRect().top + globalThis.scrollY)
  await page.getByText('Network ready', {exact: true}).waitFor()
  const original = await top()
  await provider(directory, {denied: 403, wait: 700})
  await button.click()
  await page.getByText('Checking access…').waitFor()
  assert.equal(await top(), original)
  await page.getByText(/Access denied/).waitFor()
  checkPrivate(await page.content())
  assert.equal(await top(), original)
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText(/Acceso denegado/).waitFor()
  const retry = page.getByRole('button', {name: 'Comprobar acceso'})
  await provider(directory, {records: [{...record, id: 'c'.repeat(32)}]})
  await retry.click()
  await page.getByText(/Registro inesperado/).waitFor()
  await provider(directory)
  await retry.click()
  await page.getByText(/Registro accesible/).waitFor()
  assert.ok(await retry.evaluate(el => el === globalThis.document.activeElement))
  await writeFile(join(directory, 'cloudflare.dpapi'), 'damaged')
  await retry.click()
  await page.getByText(/No se puede leer/).waitFor()
  await page.getByText('Red lista', {exact: true}).waitFor()
  await page.getByRole('button', {name: 'Detener prueba'}).click()
  await exited
})

test('removal persists on restart and does not contact Cloudflare', windows, async t => {
  const directory = await trialDirectory(t)
  await configure(directory, record.name)
  await provider(directory)
  setup(directory)
  async function run() {
    const {origin, exited} = await launch(t, directory, {env, confirm: false})
    const post = path => fetch(origin + path, {method: 'POST', headers: {origin}})
    const answer = await (await post('/api/cloudflare/check')).json()
    await post('/api/stop')
    await exited
    return answer.state
  }
  assert.equal(await run(), 'readable')
  assert.match(setup(directory, 0, true), /revoke/i)
  await assert.rejects(readFile(join(directory, 'cloudflare.dpapi')), {code: 'ENOENT'})
  assert.equal(await run(), 'missing')
  assert.equal(await readFile(join(directory, 'requests.txt'), 'utf8'), reads.repeat(2))
})
