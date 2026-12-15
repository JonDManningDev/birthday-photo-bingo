import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { request } from 'node:https'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { test } from 'node:test'
import sharp from 'sharp'
import { launch, trial, trialBrowser } from './fixture.mjs'

test('the trial rejects unexpected bodies and returns opaque request-specific errors', async t => {
  const {origin, send, connect} = await trial(t)
  const cookie = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(100).jpeg().toBuffer()
  const {id} = JSON.parse((await send('/api/photos', cookie, jpeg)).data)
  const path = '/api/photos/' + id + '/thumbnail'
  const ids = new Set()
  for (const [response, status, code] of [
    [await send('/api/gallery'), 401, 'session_required'],
    [await send(path, await connect()), 404, 'not_found'],
    [await send('/api/results', cookie, {stage: 'secret'}), 400, 'invalid_request'],
    [await send('/api/connect', cookie, {secret: true}), 400, 'invalid_request'],
    [await send(path, cookie, jpeg), 400, 'invalid_request'],
  ]) {
    assert.equal(response.status, status)
    const error = JSON.parse(response.data)
    assert.deepEqual(error, {code, requestId: error.requestId})
    assert.ok(error.requestId && !ids.has(error.requestId))
    ids.add(error.requestId)
  }
  const stop = await fetch(origin + '/api/stop', {
    method: 'POST', headers: {origin, 'content-type': 'application/json'}, body: '{}',
  })
  assert.equal(stop.status, 400)
  assert.equal((await stop.json()).code, 'invalid_request')
  assert.equal((await fetch(origin + '/api/status')).status, 200)
})

test('the guest listener rejects oversized JPEGs by declared length and streamed bytes', async t => {
  const {ca, url, connect} = await trial(t)
  const cookie = await connect()
  const size = 2 * 1024 * 1024 + 1
  const ids = new Set()
  for (const mode of ['declared', 'chunked']) {
    const headers = {origin: url, cookie, 'content-type': 'image/jpeg'}
    if (mode === 'declared') headers['content-length'] = size
    const upload = request(url + '/api/photos', {ca, method: 'POST', headers, signal: AbortSignal.timeout(5000)})
    // Fastify closes after rejecting an oversized Content-Length. Sending the body
    // then races the 413 response. Exercise the byte limit separately without a length.
    if (mode === 'chunked') upload.write(Buffer.alloc(size))
    upload.end()
    const [response] = await once(upload, 'response')
    assert.equal(response.statusCode, 413, mode)
    const error = await json(response)
    assert.deepEqual(error, {code: 'request_too_large', requestId: error.requestId})
    assert.ok(error.requestId && !ids.has(error.requestId))
    ids.add(error.requestId)
  }
})

test('an uploaded JPEG is served unchanged from temporary storage until shutdown', async t => {
  const {directory, send, connect, stop, ca, url} = await trial(t)
  const before = await readdir(directory, {recursive: true})
  const cookie = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(640).jpeg().toBuffer()
  const upload = await send('/api/photos', cookie, jpeg)
  assert.equal(upload.status, 201)
  const {id} = JSON.parse(upload.data)
  const path = '/api/photos/' + id
  const gallery = await send(path, cookie)
  assert.equal(gallery.status, 200)
  assert.equal(gallery.headers['content-type'], 'image/jpeg')
  assert.equal(gallery.headers['cache-control'], 'no-store')
  assert.ok(gallery.data.equals(jpeg))
  const files = await readdir(directory, {recursive: true})
  const stored = files.find(name => name.endsWith(id + '.jpg'))
  assert.ok(stored && (await readFile(join(directory, stored))).equals(jpeg))

  // Leave the second upload open after the server accepts the request headers.
  const partial = request(url + '/api/photos', {ca, method: 'POST', headers: {
    origin: url, cookie, 'content-type': 'image/jpeg', 'content-length': jpeg.length, expect: '100-continue',
  }})
  await once(partial, 'continue')
  partial.write(jpeg.subarray(0, 128))
  const interrupted = once(partial, 'error')
  await stop()
  assert.equal((await interrupted)[0].code, 'ECONNRESET')
  assert.deepEqual(await readdir(directory, {recursive: true}), before)
  await launch(t, directory)
  assert.equal((await send(path, cookie)).status, 401)
  assert.equal((await send(path, await connect())).status, 404)
})

test('only verified guests can submit gallery JPEGs and direct links are private to their owner', async t => {
  const {send, connect} = await trial(t)
  const owner = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(640).jpeg().toBuffer()
  const {id} = JSON.parse((await send('/api/photos', owner, jpeg)).data)
  const other = await connect()
  for (const cookie of [undefined, '__Host-bingo_trial=incorrect', other]) {
    const read = await send('/api/photos/' + id, cookie)
    assert.equal(read.headers['cache-control'], 'no-store')
    assert.equal(JSON.parse(read.data).code, cookie === other ? 'not_found' : 'session_required')
    if (cookie === other) assert.equal(read.status, 404)
    else {
      assert.equal(read.status, 401)
      assert.equal((await send('/api/photos', cookie, jpeg)).status, 401)
    }
  }
  assert.equal((await send('/api/photos', owner, jpeg.subarray(0, 64))).status, 400)
  const metadata = await sharp(jpeg).withMetadata().jpeg().toBuffer()
  assert.equal((await send('/api/photos', owner, metadata)).status, 400)
})

test('a guest prepares a camera image, retries the transfer and sees the downloaded gallery photo', async t => {
  const {ca, url} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const page = await browser.newPage({locale: 'en', viewport: {width: 320, height: 480}})
  page.setDefaultTimeout(6500)
  await page.goto(url)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  const camera = page.getByLabel('Take a photo')
  assert.equal(await camera.getAttribute('capture'), 'environment')
  const input = await sharp({
    create: {width: 3000, height: 1500, channels: 3, background: 'red'},
  }).png({compressionLevel: 0}).toBuffer()
  const held = Promise.withResolvers()
  await page.route('**/api/photos', async route => {
    await held.promise
    await route.abort()
  }, {times: 1})
  await camera.setInputFiles({name: 'camera.png', mimeType: 'image/png', buffer: input})
  await page.getByText('Uploading', {exact: true}).waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText('Subiendo', {exact: true}).waitFor()
  held.resolve()
  await page.getByText(/Se interrumpió/).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  const transfer = page.waitForResponse(url + '/api/photos')
  const download = page.waitForResponse('**/api/photos/*')
  await page.getByRole('button', {name: 'Reintentar subida'}).click()
  const result = await transfer
  assert.equal(result.status(), 201)
  const sent = result.request()
  assert.equal(await sent.headerValue('content-type'), 'image/jpeg')
  const gallery = await (await download).body()
  assert.equal(Number(await sent.headerValue('content-length')), gallery.length)
  assert.ok(gallery.length <= 2097152)
  const {format, width, height} = await sharp(gallery).metadata()
  assert.deepEqual([format, width, height], ['jpeg', 2048, 1024])
  const photo = page.getByRole('img', {name: 'Foto de la galería'})
  await photo.waitFor()
  assert.equal(await photo.evaluate(async img => { await img.decode(); return img.naturalWidth }), 2048)
  await page.getByText('Foto recibida del anfitrión').waitFor()
  await page.getByRole('button', {name: 'English'}).click()
  await page.getByText('Photo received from the host').waitFor()
})

test('library preparation can retry an interrupted HEIC decoder before any upload', async t => {
  const {ca, url} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'es'})
  page.setDefaultTimeout(5000)
  await page.goto(url)
  const library = page.getByLabel('Elegir de la galería')
  assert.equal(await library.getAttribute('capture'), null)
  const writes = []
  page.on('request', req => { if (req.url() === url + '/api/photos') writes.push(req) })
  await library.setInputFiles({name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken')})
  await page.getByText(/No se pudo abrir/).waitFor()
  const pending = Promise.withResolvers()
  await page.route('**/*.mjs', async route => {
    await pending.promise
    await route.abort()
  }, {times: 1})
  await library.setInputFiles('server/test/fixtures/portrait-rotation.heic')
  await page.getByText('Preparando foto…').waitFor()
  await page.getByRole('button', {name: 'English'}).click()
  await page.getByText('Preparing photo…').waitFor()
  pending.resolve()
  await page.getByText(/Couldn’t load HEIC/).waitFor()
  assert.equal(writes.length, 0)
  const download = page.waitForResponse('**/api/photos/*')
  await page.getByRole('button', {name: 'Retry preparation'}).click()
  const {format, width, height} = await sharp(await (await download).body()).metadata()
  assert.deepEqual([format, width, height], ['jpeg', 64, 96])
  assert.equal(writes.length, 1)
})

test('retrying a failed gallery download does not resubmit the photo', async t => {
  const {ca, url} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  page.setDefaultTimeout(4000)
  await page.goto(url)
  let uploads = 0
  page.on('request', req => { if (req.url() === url + '/api/photos') uploads++ })
  await page.route('**/api/photos/*', route => route.abort(), {times: 1})
  await page.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  await page.getByText('Photo uploaded. Download failed.').waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByRole('button', {name: 'Reintentar descarga'}).click()
  await page.getByText('Foto recibida del anfitrión').waitFor()
  assert.equal(uploads, 1)
})
