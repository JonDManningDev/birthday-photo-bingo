import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { configure, launch, trialBrowser, trialDirectory } from './fixture.mjs'

async function openTrial(t) {
  const directory = await trialDirectory(t)
  const {ca, url} = await configure(directory)
  await launch(t, directory)
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 480}})
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  return {page, directory, url}
}

test('upload receipt measures the JPEG stored on the host', async t => {
  const {page, directory, url} = await openTrial(t)
  const receipt = page.waitForResponse(url + '/api/photos')
  await page.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  const {id, stored} = await (await receipt).json()
  const file = (await readdir(directory, {recursive: true})).find(name => name.endsWith(id + '.jpg'))
  const jpeg = await readFile(join(directory, file))
  assert.deepEqual(stored, {bytes: jpeg.length, sha256: createHash('sha256').update(jpeg).digest('hex')})
})

test('a changed or truncated 200 response fails verification until the correct file returns', async t => {
  const {page, directory} = await openTrial(t)
  let original
  let path
  await page.route('**/api/photos/*', async route => {
    // Replace the directory entry because Sharp can retain a mapping on Windows.
    const id = new URL(route.request().url()).pathname.split('/').pop()
    const files = await readdir(directory, {recursive: true})
    path = join(directory, files.find(name => name.endsWith(id + '.jpg')))
    original = await readFile(path)
    const changed = Buffer.from(original)
    changed[15] ^= 1 // JFIF density. Still a displayable JPEG of the same length.
    await rename(path, path + '.original')
    await writeFile(path, changed)
    await route.continue()
  }, {times: 1})
  await page.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  await page.getByText(/Downloaded JPEG differs/).waitFor()
  assert.equal(await page.getByRole('link').count(), 0)
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText(/El JPEG descargado no coincide/).waitFor()
  await writeFile(path, original.subarray(0, 64))
  const hold = Promise.withResolvers()
  await page.route('**/api/photos/*', async route => {
    await hold.promise
    await route.continue()
  }, {times: 1})
  const position = () => page.getByText('Mis fotos').evaluate(el => el.offsetTop)
  const before = await position()
  const download = page.waitForResponse('**/api/photos/*')
  await page.getByRole('button', {name: 'Reintentar descarga'}).click()
  await page.getByText(/Descargando/).waitFor()
  assert.equal(await position(), before)
  hold.resolve()
  assert.equal((await (await download).body()).length, 64)
  await page.getByText(/El JPEG descargado no coincide/).waitFor()
  await writeFile(path, original)
  await page.getByRole('button', {name: 'Reintentar descarga'}).click()
  await page.getByText(/Integridad verificada/).waitFor()
  await page.getByRole('button', {name: 'English'}).click()
  await page.getByText(/Integrity verified/).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('a substituted upload can be stored successfully but only the prepared JPEG verifies', async t => {
  const {page, url} = await openTrial(t)
  await page.route('**/api/results', route => route.abort())
  const replacement = await sharp('prototype-assets/board-en-preview.png').resize(120).jpeg().toBuffer()
  await page.route('**/api/photos', route => route.continue({postData: replacement}), {times: 1})
  const receipt = page.waitForResponse(url + '/api/photos')
  await page.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  const substituted = await receipt
  assert.equal(substituted.status(), 201)
  const {id} = await substituted.json()
  await page.getByText(/Stored JPEG differs/).waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText(/El JPEG guardado no coincide/).waitFor()
  await page.getByRole('button', {name: 'Reintentar subida'}).click()
  await page.getByText(/Integridad verificada/).waitFor()
  await page.getByRole('link', {name: 'Abrir foto 1'}).waitFor()
  await page.reload()
  const photo = page.getByRole('link', {name: 'Open photo 1'})
  await photo.waitFor()
  assert.equal(await page.getByRole('listitem').count(), 1)
  assert.notEqual(await photo.getAttribute('href'), '/api/photos/' + id)
})

test('a high-detail photo reports actual encoding attempts and separate transfer measurements', async t => {
  const {page, url} = await openTrial(t)
  const buffer = await sharp(randomBytes(2048 * 2048 * 3), {
    raw: {width: 2048, height: 2048, channels: 3},
  }).png().toBuffer()
  const receipt = page.waitForResponse(url + '/api/photos')
  await page.getByLabel('Choose from library').setInputFiles({name: 'private.png', mimeType: 'image/png', buffer})
  const {stored} = await (await receipt).json()
  const results = page.getByLabel('Transfer measurements')
  await results.waitFor()
  const values = await results.locator('dd').allTextContents()
  assert.equal(values[0], buffer.length + ' bytes')
  assert.equal(values[1], stored.bytes + ' bytes')
  assert.ok(stored.bytes <= 2097152)
  assert.ok(Number(values[2]) >= 2)
  for (const value of [values[3], values[4], values[6]]) assert.match(value, /^\d+\.\d ms$/)
  assert.match(values[5], /^\d+ B\/s$/)
  assert.equal(values[7], 'Verified')
  assert.doesNotMatch(await results.innerText(), /private\.png|[a-f0-9]{64}/)
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByLabel('Mediciones de transferencia').getByText('Verificada', {exact: true}).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})
