import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readdir, rename, rmdir } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { launch, trial, trialBrowser } from './fixture.mjs'

test('only the uploader can list photos and retrieve thumbnails during the trial', async t => {
  const {directory, send, connect, stop} = await trial(t)
  const before = await readdir(directory, {recursive: true})
  const owner = await connect()
  const jpeg = await sharp('prototype-assets/board-en-preview.png').resize(640, 480).jpeg().toBuffer()
  const {id, stored} = JSON.parse((await send('/api/photos', owner, jpeg)).data)
  const verify = '/api/photos/' + id + '/verify'
  const proof = {prepared: stored, downloaded: stored}
  assert.equal((await send(verify, await connect(), proof)).status, 404)
  assert.equal((await send(verify, owner, {...proof, prepared: {...stored, bytes: 1}})).status, 409)
  assert.equal((await send(verify, owner, {...proof, downloaded: {...stored, sha256: '0'.repeat(64)}})).status, 409)
  assert.deepEqual(JSON.parse((await send('/api/gallery', owner)).data), [])
  assert.equal((await send(verify, owner, proof)).status, 204)
  const path = '/api/photos/' + id + '/thumbnail'
  const collection = await send('/api/gallery', owner)
  assert.equal(collection.status, 200)
  assert.equal(collection.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(collection.data), [id])
  const thumbnail = await send(path, owner)
  assert.equal(thumbnail.status, 200)
  assert.equal(thumbnail.headers['cache-control'], 'no-store')
  assert.equal(thumbnail.headers['content-type'], 'image/jpeg')
  const {format, width, height} = await sharp(thumbnail.data).metadata()
  assert.deepEqual([format, width, height], ['jpeg', 320, 240])
  const other = await connect()
  for (const cookie of [undefined, '__Host-bingo_trial=incorrect', other]) {
    const list = await send('/api/gallery', cookie)
    assert.equal(list.status, cookie === other ? 200 : 401)
    if (cookie === other) assert.deepEqual(JSON.parse(list.data), [])
    else assert.equal(JSON.parse(list.data).code, 'session_required')
    const read = await send(path, cookie)
    assert.equal(read.status, cookie === other ? 404 : 401)
    assert.equal(read.headers['cache-control'], 'no-store')
    assert.equal(JSON.parse(read.data).code, cookie === other ? 'not_found' : 'session_required')
  }
  await stop()
  assert.deepEqual(await readdir(directory, {recursive: true}), before)
  await launch(t, directory)
  assert.equal((await send(path, owner)).status, 401)
  const next = await connect()
  assert.equal((await send(path, next)).status, 404)
  assert.deepEqual(JSON.parse((await send('/api/gallery', next)).data), [])
})

test('a guest reopens both photos and follows the first thumbnail back to its gallery JPEG', async t => {
  const {ca, url} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const context = await browser.newContext({locale: 'en', viewport: {width: 320, height: 480}})
  context.setDefaultTimeout(6000)
  const page = await context.newPage()
  await page.goto(url)
  const held = Promise.withResolvers()
  await page.route('**/api/photos/*/thumbnail', async route => {
    await held.promise
    await route.continue()
  }, {times: 1})
  const input = page.getByLabel('Choose from library')
  const first = page.waitForResponse('**/api/photos/*')
  await input.setInputFiles('prototype-assets/board-en-preview.png')
  const firstDownload = await first
  const downloaded = await firstDownload.body()
  await page.getByText('Loading thumbnail…').waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText('Cargando miniatura…').waitFor()
  held.resolve()
  await page.getByRole('link', {name: 'Abrir foto 1'}).waitFor()
  const portrait = await sharp('prototype-assets/board-en-preview.png').resize(400, 640).jpeg().toBuffer()
  await page.getByLabel('Elegir de la galería').setInputFiles({name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: portrait})
  await page.getByRole('link', {name: 'Abrir foto 2'}).waitFor()
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  await page.close()

  const reopened = await context.newPage()
  await reopened.route('**/api/gallery', route => route.abort(), {times: 1})
  await reopened.goto(url)
  await reopened.getByText('Could not load your photos.').waitFor()
  await reopened.getByRole('button', {name: 'Español'}).click()
  await reopened.getByRole('button', {name: 'Reintentar galería'}).click()
  await reopened.getByRole('button', {name: 'English'}).click()
  const second = reopened.getByRole('link', {name: 'Open photo 2'})
  await second.waitFor()
  assert.equal(await second.locator('img').evaluate(img => img.naturalHeight), 320)
  const open = context.waitForEvent('page')
  const response = context.waitForEvent('response', res => res.url() === firstDownload.url())
  await reopened.getByRole('link', {name: 'Open photo 1'}).click()
  const gallery = await open
  await gallery.waitForLoadState()
  assert.ok((await (await response).body()).equals(downloaded))
  const separate = await browser.newPage({locale: 'en'})
  await separate.goto(url)
  await separate.getByText('No photos yet.').waitFor({timeout: 5000})
  assert.equal(await separate.getByRole('link').count(), 0)
})

test('retry repairs a failed thumbnail from the stored gallery JPEG without resubmission', async t => {
  const {ca, url, directory, send, connect} = await trial(t)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 480}})
  page.setDefaultTimeout(6000)
  await page.goto(url)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  let uploads = 0
  page.on('request', req => { if (req.url() === url + '/api/photos') uploads++ })
  // Lose the initial response after the host has finished writing the thumbnail.
  await page.route('**/api/photos/*/thumbnail', async route => {
    const result = await send(new URL(route.request().url()).pathname, await route.request().headerValue('cookie'))
    assert.equal(result.status, 200)
    await route.abort()
  }, {times: 1})
  const download = page.waitForResponse('**/api/photos/*')
  await page.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  const original = await download
  const bytes = await original.body()
  await page.getByText('Thumbnail unavailable. Photo saved.').waitFor()
  const path = new URL(original.url()).pathname + '/thumbnail'
  const other = await connect()
  for (const cookie of [undefined, '__Host-bingo_trial=incorrect', other]) {
    const denied = await send(path, cookie, undefined, 'POST')
    assert.equal(denied.status, cookie === other ? 404 : 401)
    assert.equal(JSON.parse(denied.data).code, cookie === other ? 'not_found' : 'session_required')
  }
  // Block the output path so Sharp cannot write a new thumbnail.
  const files = await readdir(directory, {recursive: true})
  const output = join(directory, files.find(name => name.endsWith('-thumbnail.jpg')))
  await rename(output, output + '.bak')
  await mkdir(output)
  const failed = page.waitForResponse('**/api/photos/*/thumbnail')
  await page.getByRole('button', {name: 'Retry thumbnail'}).click()
  assert.equal((await failed).status(), 503)
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText('Miniatura no disponible. Foto guardada.').waitFor()
  await rmdir(output)
  const height = () => page.getByRole('listitem').evaluate(item => item.offsetHeight)
  const before = await height()
  const held = Promise.withResolvers()
  await page.route('**/api/photos/*/thumbnail', async route => {
    await held.promise
    await route.continue()
  }, {times: 1})
  await page.getByRole('button', {name: 'Reintentar miniatura'}).click()
  await page.getByText('Reintentando…').waitFor()
  assert.equal(await height(), before)
  held.resolve()
  const link = page.getByRole('link', {name: 'Abrir foto 1'})
  await link.waitFor()
  assert.equal(await height(), before)
  assert.equal(await link.locator('img').evaluate(img => Math.max(img.naturalWidth, img.naturalHeight)), 320)
  const gallery = await send(await link.getAttribute('href'), await original.request().headerValue('cookie'))
  assert.ok(gallery.data.equals(bytes))
  assert.equal(uploads, 1)
})
