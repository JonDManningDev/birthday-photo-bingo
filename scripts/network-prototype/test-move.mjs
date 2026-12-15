import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'
import { connect as connectTls } from 'node:tls'
import sharp from 'sharp'
import { test } from 'node:test'
import { setNetworks, trial, trialBrowser } from './fixture.mjs'

const home = {adapter: 'Wi-Fi', guid: 'wifi', address: '127.0.0.1', profile: 'A', interfaceType: 71,
  connected: true, physical: true, metric: 8}
const venue = {...home, adapter: 'Ethernet', guid: 'wire', interfaceType: 6, address: '127.0.0.2', profile: 'B'}

async function dashboard(t, options) {
  const setup = await trial(t, options)
  const host = await (await trialBrowser(t, setup.ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(5000)
  await host.goto(setup.origin)
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  const click = name => host.getByRole('button', {name, exact: true}).click()
  const status = async () => (await fetch(setup.origin + '/api/status')).json()
  return {...setup, host, click, status}
}

test('cancel keeps a valid network serving and pauses guest access if it disappeared', async t => {
  const {host, directory, send, click, status} = await dashboard(t)
  await setNetworks(directory, [home, venue])
  await click('Change network')
  await host.getByRole('radio', {name: /Ethernet.*127\.0\.0\.2/}).check()
  await click('Cancel')
  await host.getByRole('button', {name: 'Change network'}).waitFor()
  assert.equal((await send('/')).status, 200)
  assert.ok((await status()).networkReady)
  await click('Español')
  await click('Cambiar red')
  await host.getByRole('radio', {name: /Ethernet/}).check()
  await setNetworks(directory, [venue])
  await click('Cancelar')
  await host.getByText(/Acceso de invitados en pausa/).waitFor()
  assert.equal((await status()).networkReady, false)
  await assert.rejects(send('/'))
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('retrying an occupied destination moves the live trial with its gallery and reports intact', async t => {
  const {host, directory, ca, url, connect, send, click, status} = await dashboard(t)
  const owner = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(640).jpeg().toBuffer()
  const {id, stored} = JSON.parse((await send('/api/photos', owner, jpeg)).data)
  const path = '/api/photos/' + id
  const thumbnail = path + '/thumbnail'
  assert.equal((await send(path + '/verify', owner, {prepared: stored, downloaded: stored})).status, 204)
  const preview = await send(thumbnail, owner)
  assert.equal(preview.status, 200)
  assert.equal((await send('/api/results', owner, {stage: 'displayed', id, retries: 0})).status, 204)
  const before = await status()
  const qr = await host.locator('canvas').evaluate(el => el.toDataURL())
  const port = Number(new URL(url).port)
  const active = connectTls({host: home.address, port, ca, servername: 'localhost'})
  t.after(() => active.destroy())
  await once(active, 'secureConnect')
  active.on('error', () => {})
  active.write('GET / HTTP/1.1\r\n')
  const blocker = createServer().listen(port, venue.address)
  t.after(() => blocker.close())
  await once(blocker, 'listening')
  await setNetworks(directory, [home, venue])
  await click('Change network')
  await host.getByRole('radio', {name: /Ethernet/}).check()
  await click('Confirm network')
  await host.getByText(/Free the port/).waitFor()
  assert.equal((await status()).networkReady, false)
  assert.ok(active.destroyed)
  await assert.rejects(send('/'))
  await new Promise(resolve => blocker.close(resolve))
  await click('Español')
  await host.getByText(/Libera el puerto/).waitFor()
  assert.ok(await host.getByRole('radio', {name: /Ethernet/}).isChecked())
  await click('Confirmar red')
  await host.getByRole('button', {name: 'Cambiar red'}).waitFor()
  assert.equal(await host.locator('canvas').evaluate(el => el.toDataURL()), qr)
  assert.equal(await host.getByLabel('Código de prueba').innerText(), before.runId)
  await assert.rejects(send('/'))
  const moved = (path, cookie = owner, method) => send(path, cookie, undefined, method, venue.address)
  assert.equal(JSON.parse((await moved('/api/connect')).data).runId, before.runId)
  assert.deepEqual(JSON.parse((await moved('/api/gallery')).data), [id])
  assert.deepEqual((await moved(path)).data, jpeg)
  assert.deepEqual((await moved(thumbnail)).data, preview.data)
  assert.deepEqual((await status()).results, before.results)
  assert.equal((await status()).networkReady, false)
  assert.equal((await moved('/api/status')).status, 404)
  assert.equal((await moved('/api/network/confirm', owner, 'POST')).status, 404)
})

test('a move releases connections even before a guest finishes its TLS handshake', async t => {
  const {url, directory, host, click} = await dashboard(t)
  const partial = createConnection(Number(new URL(url).port), home.address)
  await once(partial, 'connect')
  partial.on('error', () => {})
  try {
    await setNetworks(directory, [home, venue])
    await click('Change network')
    await host.getByRole('radio', {name: /Ethernet/}).check()
    await click('Confirm network')
    await host.getByRole('button', {name: 'Change network'}).waitFor()
    assert.ok(partial.destroyed)
  } finally {
    partial.destroy()
  }
})

test('a changed destination requires fresh review and late dashboard actions cannot affect its replacement', async t => {
  const {origin, host, directory, send, click, status} = await dashboard(t)
  await setNetworks(directory, [home, venue])
  await click('Change network')
  await host.getByRole('radio', {name: /Ethernet/}).check()
  const old = (await status()).networks.find(network => network.address === venue.address)
  await setNetworks(directory, [home, {...venue, profile: 'C'}])
  const confirm = Promise.withResolvers()
  await host.route('**/api/network/confirm', async route => {
    await confirm.promise
    await route.continue()
  }, {times: 1})
  await host.getByText('Network ready').waitFor()
  await click('Confirm network')
  await host.getByText('Checking network…').waitFor()
  assert.equal(await host.getByText('Network ready').count(), 0)
  confirm.resolve()
  await host.getByText(/Network changed/).waitFor()
  await assert.rejects(send('/', undefined, undefined, 'GET', venue.address))
  assert.equal((await send('/')).status, 200)

  const other = await host.context().browser().newPage({locale: 'en'})
  await other.goto(origin)
  const delayed = Promise.withResolvers()
  await other.route('**/api/recheck', async route => {
    await delayed.promise
    await route.continue()
  })
  const started = other.waitForRequest('**/api/recheck')
  const ended = other.waitForResponse('**/api/recheck')
  await other.getByRole('button', {name: 'Recheck'}).click()
  await started
  await host.getByRole('radio', {name: /Ethernet/}).check()
  await click('Confirm network')
  await host.getByRole('button', {name: 'Change network'}).waitFor()
  delayed.resolve()
  assert.equal((await ended).status(), 409)
  const stale = await fetch(origin + '/api/network/confirm', {method: 'POST',
    headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({id: old.id})})
  assert.equal(stale.status, 409)
  assert.equal((await status()).address, venue.address)
  await assert.rejects(send('/'))
})

test('a disconnect pauses guests with no dashboard open and reconnects the same network on its new address', async t => {
  const {origin, directory, host, connect, send, status} = await dashboard(t)
  const owner = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(320).jpeg().toBuffer()
  const {id, stored} = JSON.parse((await send('/api/photos', owner, jpeg)).data)
  const path = '/api/photos/' + id
  assert.equal((await send(path + '/verify', owner, {prepared: stored, downloaded: stored})).status, 204)
  const before = await status()
  await host.goto('about:blank')
  await setNetworks(directory, [])
  for (let i = 0; i < 50 && await send('/').catch(() => false); i++) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal((await status()).networkReady, false)
  await assert.rejects(send('/'))
  await host.goto(origin)
  await host.getByText(/Network disconnected/).waitFor()
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByText(/Red desconectada/).waitFor()
  const destination = '127.0.0.2'
  await setNetworks(directory, [{...home, address: destination}])
  await host.getByText(/Cambió la dirección/).waitFor()
  await host.getByRole('button', {name: 'English'}).click()
  await host.getByText(/Address changed/).waitFor()
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  const after = await status()
  assert.equal(after.runId, before.runId)
  assert.equal(after.guestUrl, before.guestUrl)
  assert.notEqual(after.selection, before.selection)
  assert.equal(after.networkReady, false)
  await assert.rejects(send('/'))
  assert.deepEqual((await send(path, owner, undefined, 'GET', destination)).data, jpeg)
})

test('a reused adapter and address require fresh approval for a different or unrecognized network', async t => {
  const {host, directory, click, connect, send, status} = await dashboard(t)
  await host.getByText('Network ready').waitFor()
  const owner = await connect()
  const before = await status()
  await setNetworks(directory, [{...home, profile: 'B'}])
  await host.getByText(/Network changed or unrecognized/).waitFor()
  await assert.rejects(send('/'))
  assert.equal((await status()).networkReady, false)
  await click('Change network')
  await click('Cancel')
  await host.getByText(/Guest access paused/).waitFor()
  await assert.rejects(send('/'))
  await click('Español')
  await click('Cambiar red')
  const radio = host.getByRole('radio', {name: /Wi-Fi/})
  await radio.focus()
  await host.waitForResponse('**/api/status')
  await host.waitForResponse('**/api/status')
  assert.ok(await radio.evaluate(input => input.matches(':focus')))
  await click('Confirmar red')
  await host.getByText('Red lista').waitFor()
  assert.equal((await status()).runId, before.runId)
  assert.equal((await send('/api/gallery', owner)).status, 200)
  await setNetworks(directory, [{...home, profile: ''}])
  await host.getByText(/La red cambió o no se reconoce/).waitFor()
  await assert.rejects(send('/'))
  await click('Cambiar red')
  await click('Confirmar red')
  await host.getByText('Red lista').waitFor()
  await setNetworks(directory, [])
  await host.getByText(/Red desconectada/).waitFor()
  await setNetworks(directory, [{...home, profile: ''}])
  await host.getByText(/La red cambió o no se reconoce/).waitFor()
  await assert.rejects(send('/'))
})

test('disconnect during automatic recovery leaves HTTPS off until a new review or a known network returns', async t => {
  const {directory, host, send, status, click} = await dashboard(t, {
    env: {NODE_OPTIONS: '--import=' + new URL('slow-certificate.mjs', import.meta.url).href, TRIAL_CERT_DELAY: '2000'},
  })
  const destination = '127.0.0.2'
  const before = await status()
  await setNetworks(directory, [{...home, address: destination}])
  let current = before
  for (let i = 0; i < 100 && (!current.selection || current.selection === before.selection); i++) {
    await new Promise(resolve => setTimeout(resolve, 50))
    current = await status()
  }
  assert.ok(current.selection && current.selection !== before.selection)
  assert.equal(current.networkReady, false)
  await setNetworks(directory, [])
  await assert.rejects(send('/'))
  const disconnected = host.getByText(/Network disconnected/)
  for (let i = 0; i < 100 && !await disconnected.isVisible(); i++) {
    await assert.rejects(send('/', undefined, undefined, 'GET', destination))
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  await disconnected.waitFor()
  assert.equal((await status()).networkReady, false)
  await setNetworks(directory, [{...home, address: destination, profile: 'B'}])
  await host.getByText(/Network changed or unrecognized/).waitFor()
  await click('Change network')
  await click('Confirm network')
  await host.getByText('Listening', {exact: true}).waitFor()
  assert.equal((await status()).runId, before.runId)
  assert.equal((await send('/', undefined, undefined, 'GET', destination)).status, 200)
})

test('a failed address change retires old access and offers a manual retry on the same network', async t => {
  const {directory, host, send, status, click, url} = await dashboard(t)
  const before = await status()
  const destination = '127.0.0.2'
  const blocker = createServer().listen(Number(new URL(url).port), destination)
  t.after(() => blocker.close())
  await once(blocker, 'listening')
  await setNetworks(directory, [{...home, address: destination}])
  await host.getByText(/Free the port/).waitFor()
  await host.getByText(/Address changed/).waitFor()
  await assert.rejects(send('/'))
  assert.equal((await status()).networkReady, false)
  await new Promise(resolve => blocker.close(resolve))
  await click('Español')
  await host.getByText(/Libera el puerto/).waitFor()
  await click('Cambiar red')
  await click('Confirmar red')
  await host.getByText('En espera de conexiones').waitFor()
  assert.equal((await status()).runId, before.runId)
  assert.equal((await send('/', undefined, undefined, 'GET', destination)).status, 200)
})
