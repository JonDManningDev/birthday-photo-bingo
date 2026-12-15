import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { configure, launch, setNetworks, trial, trialBrowser, trialDirectory } from './fixture.mjs'

test('first contact requires the current listener even when optional reporting is unavailable', async t => {
  const {ca, url, origin, send} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  page.setDefaultTimeout(5000)
  const release = Promise.withResolvers()
  const sent = Promise.withResolvers()
  await page.route('**/api/results', route => route.abort())
  await page.route('**/api/connect', async route => {
    const {status, headers, data} = await send('/api/connect')
    sent.resolve()
    await release.promise
    await route.fulfill({status, headers: {...headers, 'set-cookie': headers['set-cookie'][0]}, body: data})
  }, {times: 1})
  await page.goto(url)
  await sent.promise
  const status = await (await fetch(origin + '/api/status')).json()
  const moved = await fetch(origin + '/api/network/confirm', {method: 'POST',
    headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({id: status.networks[0].id})})
  assert.equal((await moved.json()).listener, 'ready')
  release.resolve()
  await page.getByText('Could not connect').waitFor()
  await page.getByRole('button', {name: 'Try again'}).click()
  await page.getByText(status.runId, {exact: true}).waitFor()
  await page.getByText(/Some results did not reach/).waitFor()
})

test('retry on the open page rechecks the host and preserves an interrupted upload', async t => {
  const {ca, url} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'es', viewport: {width: 320, height: 550}})
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  await page.getByText('Conectado', {exact: true}).waitFor()
  const run = await page.locator('strong').innerText()
  await page.route('**/api/photos', route => route.abort(), {times: 1})
  await page.getByLabel('Tomar una foto').setInputFiles('prototype-assets/board-es-preview.png')
  await page.getByText(/Se interrumpió/).waitFor()

  const retry = page.getByRole('button', {name: 'Reconectar', exact: true})
  await page.route('**/api/connect', route => route.abort(), {times: 1})
  await retry.click()
  await page.getByRole('status').filter({hasText: 'No se pudo conectar'}).waitFor()
  assert.equal(await page.getByText(run, {exact: true}).count(), 0)
  const held = Promise.withResolvers()
  await page.route('**/api/connect', async route => {
    await held.promise
    await route.continue()
  }, {times: 1})
  const again = page.getByRole('button', {name: 'Reintentar', exact: true})
  const position = () => retry.or(again).evaluate(el => el.offsetTop)
  const top = await position()
  await again.click()
  await page.getByRole('status').filter({hasText: 'Conectando…'}).waitFor()
  assert.equal(await position(), top)
  held.resolve()
  await page.getByText(run, {exact: true}).waitFor()
  assert.equal(await position(), top)
  assert.ok(await retry.evaluate(el => el.matches(':focus')))
  await page.getByRole('button', {name: 'Reintentar subida'}).click()
  await page.getByText(/Integridad verificada/).waitFor()
  await page.getByRole('link', {name: 'Abrir foto 1'}).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('only a fresh remote connection verifies the current listener across consecutive moves', async t => {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  const peer = address => writeFile(join(directory, 'peer.txt'), address)
  await peer('127.0.0.1')
  const {origin} = await launch(t, directory, {
    env: {NODE_OPTIONS: '--import=' + new URL('isolated-peer.mjs', import.meta.url).href},
  })
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 540}})
  host.setDefaultTimeout(6500)
  await host.goto(origin)
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  const guest = await browser.newPage({locale: 'en'})
  guest.setDefaultTimeout(5000)
  await guest.setExtraHTTPHeaders({'X-Forwarded-For': '192.168.0.99'})
  await guest.goto(url)
  await guest.getByText('No photos yet.').waitFor()
  const status = async () => (await fetch(origin + '/api/status')).json()
  const reconnect = async () => {
    const result = guest.waitForResponse('**/api/results')
    await guest.getByRole('button', {name: 'Reconnect'}).click()
    assert.equal((await result).status(), 204)
  }
  await peer('192.168.0.2')
  await reconnect()
  await host.getByText('Network ready', {exact: true}).waitFor()
  await host.getByText('Unverified', {exact: true}).waitFor()
  assert.equal((await status()).remoteDevices, 0)

  await peer('192.168.0.3')
  await reconnect()
  const verified = host.getByRole('status').filter({hasText: 'Guest connection verified'})
  await verified.waitFor()
  assert.equal((await status()).remoteDevices, 1)
  const wifi = {adapter: 'Wi-Fi', guid: 'wifi', address: '127.0.0.1',
    interfaceType: 71, connected: true, physical: true, metric: 12}
  await setNetworks(directory, [])
  await host.getByText(/Network disconnected/).waitFor()
  assert.equal((await status()).remoteDevices, 0)
  await setNetworks(directory, [{...wifi, profile: 'A'}])
  await host.getByText(/Network reconnected/).waitFor()
  await host.getByText('Network ready', {exact: true}).waitFor()
  await host.getByText('Unverified', {exact: true}).waitFor()
  await reconnect()
  await verified.waitFor()
  for (const profile of ['B', 'A']) {
    await setNetworks(directory, [{...wifi, profile}])
    await host.getByRole('button', {name: 'Change network'}).click()
    await host.getByRole('button', {name: 'Confirm network'}).click()
    await host.getByRole('button', {name: 'Change network'}).waitFor()
    await host.getByText('Unverified', {exact: true}).waitFor()
    assert.equal((await status()).remoteDevices, 0)
    await reconnect()
    await verified.waitFor()
    assert.equal((await status()).devices, 1)
  }
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByRole('status').filter({hasText: 'Conexión de invitados verificada'}).waitFor()
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

async function submit(page, picker, name) {
  const receipt = page.waitForResponse('**/api/photos')
  const downloaded = page.waitForResponse('**/api/photos/*')
  const verification = page.waitForResponse('**/api/photos/*/verify')
  await page.getByLabel(picker).setInputFiles('prototype-assets/board-en-preview.png')
  const response = await receipt
  const {id, stored} = await response.json()
  const jpeg = await (await downloaded).body()
  assert.equal(jpeg.length, stored.bytes)
  assert.equal(createHash('sha256').update(jpeg).digest('hex'), stored.sha256)
  const verified = await verification
  assert.equal(verified.status(), 204)
  assert.deepEqual(verified.request().postDataJSON(), {prepared: stored, downloaded: stored})
  await page.getByRole('link', {name}).waitFor()
  return id
}

test('late verification and thumbnail reports cannot count on the next listener', async t => {
  const {ca, url, origin} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.getByText('No photos yet.').waitFor()
  const release = Promise.withResolvers()
  const reports = ['verified', 'displayed']
  await page.route('**/api/results', async route => {
    if (reports.includes(route.request().postDataJSON().stage)) await release.promise
    await route.continue()
  })
  const held = reports.map(stage => page.waitForRequest(request => request.url().endsWith('/api/results')
    && request.postDataJSON().stage === stage))
  await submit(page, 'Take a photo', 'Open photo 1')
  await Promise.all(held)
  const status = async () => (await fetch(origin + '/api/status')).json()
  const before = await status()
  const move = await fetch(origin + '/api/network/confirm', {method: 'POST',
    headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({id: before.networks[0].id})})
  assert.equal((await move.json()).listener, 'ready')
  const replies = reports.map(stage => page.waitForResponse(response => response.url().endsWith('/api/results')
    && response.request().postDataJSON().stage === stage))
  release.resolve()
  assert.deepEqual((await Promise.all(replies)).map(response => response.status()), [409, 409])
  await page.getByText(/Some results did not reach/).waitFor()
  assert.deepEqual((await status()).results, before.results)
})

test('a delayed connection reply cannot confirm a retired listener and galleries stay private on retry', async t => {
  const {ca, url, origin, send} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const page = await browser.newPage({locale: 'en'})
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.getByText('No photos yet.').waitFor()
  const [cookie] = await page.context().cookies(url)
  const owner = cookie.name + '=' + cookie.value
  const original = await submit(page, 'Take a photo', 'Open photo 1')
  const old = await send('/api/connect', owner)
  const status = await (await fetch(origin + '/api/status')).json()
  const release = Promise.withResolvers()
  await page.route('**/api/connect', async route => {
    await release.promise
    await route.fulfill({status: old.status, headers: old.headers, body: old.data})
  }, {times: 1})
  await page.getByRole('button', {name: 'Reconnect'}).click()
  await page.getByText('Connecting…').waitFor()
  const moved = await fetch(origin + '/api/network/confirm', {method: 'POST',
    headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({id: status.networks[0].id})})
  assert.equal((await moved.json()).listener, 'ready')
  release.resolve()
  await page.getByText('Could not connect').waitFor()
  await page.getByRole('button', {name: 'Try again'}).click()
  await page.getByText(status.runId, {exact: true}).waitFor()
  await page.reload()
  await page.getByRole('link', {name: 'Open photo 1'}).waitFor()
  const fresh = await browser.newPage({locale: 'es'})
  fresh.setDefaultTimeout(5000)
  await fresh.goto(url)
  await fresh.getByText('Todavía no hay fotos.').waitFor()
  const [other] = await fresh.context().cookies(url)
  const newcomer = other.name + '=' + other.value
  const second = await submit(page, 'Choose from library', 'Open photo 2')
  const first = await submit(fresh, 'Tomar una foto', 'Abrir foto 1')
  assert.deepEqual(JSON.parse((await send('/api/gallery', owner)).data), [original, second])
  assert.deepEqual(JSON.parse((await send('/api/gallery', newcomer)).data), [first])
  for (const suffix of ['', '/thumbnail']) {
    const path = '/api/photos/' + original + suffix
    assert.equal((await send(path, owner)).status, 200)
    const denied = await send(path, newcomer)
    assert.equal(denied.status, 404)
    assert.equal(denied.headers['cache-control'], 'no-store')
    assert.equal(JSON.parse(denied.data).code, 'not_found')
  }
})
