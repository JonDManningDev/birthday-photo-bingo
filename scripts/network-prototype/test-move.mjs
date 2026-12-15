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

async function dashboard(t) {
  const setup = await trial(t)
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
