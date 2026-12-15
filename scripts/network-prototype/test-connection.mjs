import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import jsQR from 'jsqr'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { configure, launch, setNetworks, trial, trialBrowser, trialDirectory } from './fixture.mjs'
import { get } from 'node:https'

test('returning from the camera preserves an active transfer but a new run drops old photos and late work', async t => {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  const {origin, exited} = await launch(t, directory)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  page.setDefaultTimeout(6000)
  await page.goto(url)
  const camera = page.getByLabel('Take a photo')
  const select = () => camera.setInputFiles('prototype-assets/board-en-preview.png')
  const held = Promise.withResolvers()
  await page.route('**/api/photos', async route => {
    await held.promise
    await route.continue()
  }, {times: 1})
  await select()
  await page.getByText('Uploading', {exact: true}).waitFor()
  const checked = page.waitForResponse('**/api/connect')
  await page.evaluate(() => globalThis.document.dispatchEvent(new Event('visibilitychange')))
  await checked
  held.resolve()
  await page.getByRole('link', {name: 'Open photo 1'}).waitFor()
  const delayed = Promise.withResolvers()
  await page.route('**/api/photos/*', async route => {
    await delayed.promise
    await route.abort()
  }, {times: 1})
  await select()
  await page.getByText('Photo uploaded. Downloading…').waitFor()
  await fetch(origin + '/api/stop', {method: 'POST', headers: {origin}})
  await exited
  const restarted = await launch(t, directory)
  const status = await (await fetch(restarted.origin + '/api/status')).json()
  await page.evaluate(() => globalThis.dispatchEvent(new Event('online')))
  await page.getByText(status.runId, {exact: true}).waitFor()
  await page.getByText('No photos yet.').waitFor()
  delayed.resolve()
  assert.equal(await page.getByRole('link').count(), 0)
  await page.context().clearCookies()
  const reconnected = page.waitForResponse('**/api/connect')
  const rejected = page.waitForResponse('**/api/photos')
  await select()
  assert.equal((await rejected).status(), 401)
  await reconnected
  await page.getByText('No photos yet.').waitFor()
  await select()
  await page.getByRole('link', {name: 'Open photo 1'}).waitFor()
  const after = await (await fetch(restarted.origin + '/api/status')).json()
  assert.equal(after.devices, 2)
  assert.ok(!after.results.some(row => row.stage.endsWith('Failed')))
})

async function decode(qr) {
  const {data, info} = await sharp(await qr.screenshot()).ensureAlpha().raw().toBuffer({resolveWithObject: true})
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height)
  assert.ok(code, 'The displayed QR must be readable')
  return code.data
}

test('Stop preserves the invitation but old cookies and both photo links expire across cold starts', async t => {
  const {directory, ca, origin, url, connect, send, exited} = await trial(t)
  const host = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  const run = host.getByLabel('Run code')
  const codes = new Set([await run.innerText()])
  assert.equal(await decode(host.getByRole('img')), url)
  const initialFiles = await readdir(directory, {recursive: true})
  const protectedFiles = ['settings.env', 'key.pem', 'chain.pem']
  const contents = await Promise.all(protectedFiles.map(file => readFile(join(directory, file))))
  const cookie = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(640).jpeg().toBuffer()
  const {id, stored} = JSON.parse((await send('/api/photos', cookie, jpeg)).data)
  const photo = '/api/photos/' + id
  const paths = [photo, photo + '/thumbnail']
  assert.equal((await send(photo + '/verify', cookie, {prepared: stored, downloaded: stored})).status, 204)
  for (const path of paths) assert.equal((await send(path, cookie)).status, 200)
  assert.deepEqual(JSON.parse((await send('/api/gallery', cookie)).data), [id])
  // Leave another upload awaiting verification at shutdown.
  assert.equal((await send('/api/photos', cookie, jpeg)).status, 201)
  assert.ok((await readdir(directory, {recursive: true})).length > initialFiles.length)
  async function stop(exited) {
    await host.getByRole('button', {name: 'Stop trial'}).click()
    await host.getByText('Trial stopped').waitFor()
    assert.equal((await exited)[0], 0)
    assert.equal(await host.getByText('Waiting for guest reports…').count(), 0)
    assert.deepEqual(await readdir(directory, {recursive: true}), initialFiles)
    for (const [index, file] of protectedFiles.entries()) {
      assert.ok(contents[index].equals(await readFile(join(directory, file))), file + ' changed')
    }
  }
  await stop(exited)

  for (const address of ['127.0.0.1', '127.0.0.2']) {
    if (address === '127.0.0.2') {
      await setNetworks(directory, [{adapter: 'Wi-Fi', address, guid: 'wifi', profile: 'B',
        interfaceType: 71, physical: true, connected: true, metric: 12}])
    }
    const next = await launch(t, directory, {confirm: false})
    await host.goto(next.origin)
    await host.getByRole('radio', {name: 'Wi-Fi · ' + address, checked: true}).waitFor()
    const request = (path, token) => send(path, token, undefined, undefined, address)
    await assert.rejects(request('/'))
    if (address === '127.0.0.2') await assert.rejects(send('/'))
    await host.getByRole('button', {name: 'Confirm network'}).click()
    const code = await run.innerText()
    assert.ok(!codes.has(code))
    codes.add(code)
    assert.equal(await decode(host.getByRole('img')), url)
    await host.getByText('Devices this run · 0').waitFor()
    assert.equal((await request('/api/gallery', cookie)).status, 401)
    const connection = await request('/api/connect', cookie)
    assert.equal(JSON.parse(connection.data).runId, code)
    const fresh = connection.headers['set-cookie'][0].split(';')[0]
    assert.ok(fresh !== cookie)
    assert.deepEqual(JSON.parse((await request('/api/gallery', fresh)).data), [])
    for (const path of paths) {
      for (const [token, expected] of [[cookie, 401], [fresh, 404]]) {
        const response = await request(path, token)
        assert.equal(response.status, expected)
        assert.equal(response.headers['cache-control'], 'no-store')
        assert.equal(JSON.parse(response.data).code, expected === 401 ? 'session_required' : 'not_found')
      }
    }
    await stop(next.exited)
  }
})

test('only physical routes compete and the host can override the preferred route without changing the invitation', async t => {
  const directory = await trialDirectory(t)
  const {url, ca} = await configure(directory)
  const wifi = {adapter: 'Wi-Fi', guid: 'wireless', profile: 'home', address: '127.0.0.1',
    connected: true, physical: true, interfaceType: 71, metric: 30}
  await setNetworks(directory, [
    {...wifi, adapter: 'VPN', address: '127.0.0.3', interfaceType: 53, metric: 1},
    {...wifi, adapter: 'Virtual', address: '127.0.0.4', physical: false, metric: 2},
    {...wifi, adapter: 'Duplicate Wi-Fi', guid: 'duplicate', address: '127.0.0.4', metric: 3},
    {...wifi, adapter: 'Offline', connected: false, metric: 3},
    wifi,
    {...wifi, adapter: 'Ethernet', guid: 'wired', address: '127.0.0.2', interfaceType: 6, metric: 5},
  ])
  const {origin} = await launch(t, directory, {confirm: false})
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'es', viewport: {width: 320, height: 620}})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  await host.addStyleTag({content: 'html { font-size: 125% }'})
  const preferred = host.getByRole('radio', {name: /Ethernet.*127\.0\.0\.2/})
  assert.ok(await preferred.isChecked())
  assert.equal(await host.getByRole('radio').count(), 2)
  await host.getByText('Recomendada').waitFor()
  await host.getByRole('radio', {name: /Wi-Fi/}).check()
  await host.getByRole('button', {name: 'Confirmar red'}).click()
  assert.equal(await decode(host.getByRole('img', {name: 'Código QR del enlace de la fiesta'})), url)
  const reach = address => new Promise((resolve, reject) => {
    get(url, {ca, agent: false, family: 4, lookup: (_name, _options, callback) => callback(null, address, 4)}, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
  assert.equal(await reach('127.0.0.1'), 200)
  await assert.rejects(reach('127.0.0.2'))
})

test('screen and print show only the stable HTTPS party URL in the QR', async t => {
  const directory = await trialDirectory(t)
  const {url} = await configure(directory)
  const {origin} = await launch(t, directory)
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(3500)
  await host.goto(origin)
  assert.equal(await decode(host.getByRole('img', {name: 'QR code for the party link'})), url)
  await host.getByRole('button', {name: 'Español'}).click()
  await host.evaluate(() => { globalThis.print = () => { globalThis.printCalled = true } })
  await host.getByRole('button', {name: 'Imprimir'}).click()
  assert.equal(await host.evaluate(() => globalThis.printCalled), true)
  await host.emulateMedia({media: 'print'})
  assert.equal(await decode(host.getByRole('img', {name: 'Código QR del enlace de la fiesta'})), url)
  const invitation = await host.locator('body').innerText()
  assert.ok(invitation.includes(url))
  assert.match(invitation, /Scan/)
  assert.match(invitation, /Escanea/)
  assert.doesNotMatch(invitation, /DNS|Detener|127\.0\.0\.1/)
})

test('a live guest can retry in either language and compare the run code with the dashboard', async t => {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  const {origin} = await launch(t, directory)
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'en'})
  host.setDefaultTimeout(4500)
  await host.goto(origin)
  const decoded = await decode(host.getByRole('img'))
  const guest = await browser.newPage({locale: 'es', viewport: {width: 320, height: 480}})
  guest.setDefaultTimeout(4500)
  await guest.route('**/api/connect', async route => {
    await guest.getByText('Conectando…').waitFor()
    await route.abort()
  }, {times: 1})
  await guest.goto(decoded)
  assert.equal(new URL(guest.url()).origin, url)
  await guest.getByText('No se pudo conectar').waitFor()
  await guest.getByRole('button', {name: 'English'}).click()
  await guest.getByRole('button', {name: 'Try again'}).click()
  await guest.getByText('Connected', {exact: true}).waitFor()
  const run = await host.getByLabel('Run code').innerText()
  assert.match(run, /^[A-F0-9]{6}$/)
  await guest.getByText(run, {exact: true}).waitFor()
  await guest.getByRole('button', {name: 'Español'}).click()
  await guest.getByText('Conectado', {exact: true}).waitFor()
  await guest.addStyleTag({content: 'html { font-size: 125% }'})
  assert.ok(await guest.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  await host.getByText('Devices this run · 1').waitFor()
  await host.getByText('Unverified', {exact: true}).waitFor()
  assert.equal(await guest.evaluate(async () => (await fetch('/api/status')).status), 404)
  assert.equal(await guest.evaluate(async () => (await fetch('/api/stop', {method: 'POST'})).status), 404)
})
test('one session per browser survives reopening only within the current run', async t => {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  const {origin, exited} = await launch(t, directory)
  const browser = await trialBrowser(t, ca)
  const first = await browser.newContext({locale: 'en'})
  const second = await browser.newContext({locale: 'en'})
  async function connect(context) {
    const page = await context.newPage()
    const result = page.waitForResponse(url + '/api/connect', {timeout: 4500})
    await page.goto(url)
    const response = await result
    assert.equal(response.headers()['cache-control'], 'no-store')
    const data = await response.json()
    assert.deepEqual(Object.keys(data), ['runId'])
    await page.getByText(data.runId, {exact: true}).waitFor({timeout: 4000})
    const [cookie] = await context.cookies(url)
    assert.ok(cookie?.name.startsWith('__Host-') && cookie.secure && cookie.httpOnly)
    assert.equal(cookie.domain, 'localhost')
    assert.equal(cookie.path, '/')
    assert.equal(cookie.sameSite, 'Strict')
    await page.close()
    return {runId: data.runId, token: cookie.value}
  }
  const status = async dashboard => (await fetch(dashboard + '/api/status')).json()
  assert.equal((await status(origin)).devices, 0)
  const original = await connect(first)
  const reopened = await connect(first)
  assert.ok(reopened.token === original.token)
  assert.equal((await status(origin)).devices, 1)
  const other = await connect(second)
  assert.ok(other.token !== original.token)
  assert.equal(other.runId, original.runId)
  assert.equal((await status(origin)).devices, 2)
  assert.equal((await status(origin)).remoteDevices, 0)
  await fetch(origin + '/api/stop', {method: 'POST', headers: {origin}})
  await exited
  const restarted = await launch(t, directory)
  assert.equal((await status(restarted.origin)).devices, 0)
  const next = await connect(first)
  assert.notEqual(next.runId, original.runId)
  assert.ok(next.token !== original.token)
  assert.equal((await status(restarted.origin)).devices, 1)
})
