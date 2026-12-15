import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { configure, dnsPublisher, home, launch, setNetworks, trialBrowser, trialDirectory, trialRequests, venue } from './fixture.mjs'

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

async function updateTrial(t, initial = record) {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory, record.name)
  await dnsPublisher(directory)({})
  await provider(directory, {records: [initial]})
  setup(directory)
  const {origin} = await launch(t, directory, {env})
  const status = async () => (await fetch(origin + '/api/status')).json()
  const requests = () => readFile(join(directory, 'requests.txt'), 'utf8')
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  page.setDefaultTimeout(8000)
  await page.goto(origin)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  await page.getByText(/Record readable/).waitFor()
  const update = page.getByRole('button', {name: 'Update DNS and measure'})
  async function move(network) {
    await setNetworks(directory, [home, venue])
    await page.getByRole('button', {name: 'Change network'}).click()
    await page.getByRole('radio', {name: new RegExp(network.adapter)}).check()
    const checked = page.waitForResponse('**/api/cloudflare/check')
    await page.getByRole('button', {name: 'Confirm network'}).click()
    await checked
    await page.getByText(/Record readable/).waitFor()
  }
  return {directory, url, ca, origin, page, status, requests, update, move}
}

test('recovery needs explicit confirmation on the verified destination and has no timing', windows, async t => {
  const {status, requests, move, page, update} = await updateTrial(t, {...record, content: home.address})
  await move(venue)
  await update.click()
  await page.getByText(/DNS update verified/).waitFor()
  const restore = page.getByRole('button', {name: 'Confirm DNS restoration'})
  assert.ok(!await restore.isVisible())
  await move(home)
  await page.getByText(/Restore the last verified address/).waitFor()
  assert.equal((await requests()).match(/PATCH/g).length, 1)
  await restore.click()
  await page.getByText(/Restoration verified/).waitFor()
  const {moves} = await status()
  assert.equal(moves[1].updates[0].kind, 'update')
  const [recovery] = moves[2].updates
  assert.equal(recovery.kind, 'restore')
  assert.equal(recovery.outcome, 'applied')
  assert.equal(recovery.dispatchMs, null)
  assert.equal(recovery.responseMs, null)
  assert.ok((await requests()).endsWith('{"content":"127.0.0.1"}\n' + reads))
})

test('only an explicit update changes the reviewed A record and verifies the result', windows, async t => {
  const {status, requests, page, update} = await updateTrial(t)
  assert.equal(await requests(), reads.repeat(2))
  await page.getByText(/192\.168\.1\.21 → 127\.0\.0\.1/).waitFor()
  const position = () => update.evaluate(el => el.getBoundingClientRect().top + globalThis.scrollY)
  const initial = await position()
  await update.click()
  await page.getByText(/DNS update verified/).waitFor()
  assert.ok(await page.getByText(/Verified address · 127\.0\.0\.1/).isVisible())
  assert.ok(await update.evaluate(el => el === globalThis.document.activeElement))
  assert.equal(await position(), initial)
  const [attempt] = (await status()).moves[0].updates
  assert.equal(attempt.kind, 'update')
  assert.equal(attempt.outcome, 'applied')
  assert.ok(attempt.dispatchMs > 0 && attempt.responseMs > 0)
  assert.equal(await requests(), reads.repeat(3) + 'PATCH ' + base + '/zones/' + zone + '/dns_records/' + record.id
    + ' {"content":"127.0.0.1"}\n' + reads)
  checkPrivate(await page.content())
  checkPrivate(JSON.stringify(await status()))
  await page.reload()
  await page.getByText(/Address unchanged/).waitFor()
  assert.ok(await update.isDisabled())
  assert.equal((await status()).moves[0].updates.length, 1)
  assert.equal((await requests()).match(/PATCH/g).length, 1)
})

test('denied and lost replies never repeat the change, and readback resolves each attempt', windows, async t => {
  const {directory, status, page, requests} = await updateTrial(t)
  await page.getByRole('button', {name: 'Español'}).click()
  const button = name => page.getByRole('button', {name})
  const update = button('Actualizar DNS y medir')
  for (const [patch, outcome, message] of [
    [{deny: true}, 'unchanged', /Edición denegada/],
    [{lost: true, skip: true}, 'unchanged', /DNS sin cambios/],
    [{lost: true, unavailable: true}, 'unknown', /Resultado desconocido/],
  ]) {
    await provider(directory, {patch})
    await update.click()
    await page.getByText(message).waitFor()
    const {moves} = await status()
    const last = moves[0].updates.at(-1)
    assert.equal(last.outcome, outcome)
    assert.equal(last.responseMs, null)
    assert.equal((await requests()).match(/PATCH/g).length, moves[0].updates.length)
    assert.ok(await update.isDisabled())
    await provider(directory)
    await button('Comprobar acceso').click()
    await page.getByText(/Registro accesible/).waitFor()
  }
  await provider(directory, {patch: {lost: true}})
  await update.click()
  await page.getByText(/Actualización de DNS verificada/).waitFor()
  const last = (await status()).moves[0].updates.at(-1)
  assert.equal(last.outcome, 'applied')
  assert.equal(last.responseMs, null)
  assert.equal((await requests()).match(/PATCH/g).length, 4)
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  checkPrivate(await page.content())
})

test('a changed record blocks the write and cannot be accepted by a reload', windows, async t => {
  const {directory, requests, update, page, status} = await updateTrial(t)
  await provider(directory, {records: [{...record, content: '192.168.1.222'}]})
  const blocked = page.waitForResponse('**/api/cloudflare/update')
  await update.click()
  assert.equal((await blocked).status(), 409)
  assert.equal((await status()).moves[0].updates.length, 0)
  assert.ok(!(await requests()).includes('PATCH'))
  await page.reload()
  await page.getByText(/Unexpected record/).waitFor()
  assert.ok(await update.isDisabled())
  await provider(directory, {patch: {lost: true, changes: {ttl: 300}}})
  await page.getByRole('button', {name: 'Check access'}).click()
  await update.click()
  await page.getByText(/Record changed/).waitFor()
  assert.equal((await status()).moves[0].updates[0].outcome, 'conflict')
  assert.equal((await requests()).match(/PATCH/g).length, 1)
})

test('a review authorizes only its displayed selection and only once, even across a move', windows, async t => {
  const {origin, url, ca, requests, status, directory} = await updateTrial(t)
  const path = '/api/cloudflare/update'
  const review = async () => {
    const response = await fetch(origin + '/api/cloudflare/check', {method: 'POST', headers: {origin}})
    return {'x-dns-review': response.headers.get('x-dns-review'), 'x-network-selection': (await status()).selection}
  }
  const post = (headers, body, endpoint = path) => fetch(origin + endpoint, {method: 'POST', headers: {origin, ...headers}, body})
  const headers = await review()
  assert.equal((await trialRequests(url, ca)(path, undefined, undefined, 'POST', home.address)).status, 404)
  assert.equal((await post({...headers, origin: url})).status, 403)
  assert.equal((await post(headers, 'target')).status, 400)
  assert.equal((await post(headers, undefined, path + '?id=other')).status, 400)
  assert.equal((await post(headers, undefined, '/api/cloudflare/restore')).status, 409)
  assert.equal((await post({...headers, 'x-network-selection': 'stale'})).status, 409)
  assert.ok(!(await requests()).includes('PATCH'))
  await provider(directory, {wait: 450})
  const stale = post(headers)
  await setNetworks(directory, [venue])
  assert.equal((await stale).status, 409)
  assert.ok(!(await requests()).includes('PATCH'))
  const confirm = async () => {
    const id = (await status()).networks[0].id
    const response = await post({'content-type': 'application/json'}, JSON.stringify({id}), '/api/network/confirm')
    assert.equal(response.status, 200)
  }
  await confirm()
  await provider(directory, {patch: {wait: 1500}})
  const fresh = await review()
  const first = post(fresh)
  const deadline = Date.now() + 6000
  while (!(await requests()).includes('PATCH')) {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.equal((await post(fresh)).status, 409)
  await confirm()
  assert.equal((await first).status, 200)
  const {moves} = await status()
  assert.equal(moves[1].updates[0].outcome, 'applied')
  assert.equal(moves[2].updates.length, 0)
  assert.equal((await post(fresh)).status, 409)
  assert.equal((await requests()).match(/PATCH/g).length, 1)
})
