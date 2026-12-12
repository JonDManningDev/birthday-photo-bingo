import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {fixtureId} from '../server/src/database/fixture.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

const portrait = {name: 'portrait.heic', mimeType: 'image/heic',
  buffer: await readFile('server/test/fixtures/portrait-rotation.heic')}

test('guests prepare HEIC locally and upload only an upright gallery JPEG', async t => {
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  console.log('Chrome ' + browser.version())
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  project.run('local:seed', 'pipe')
  const url = await startPhoneGateway(t, project)
  const page = await browser.newPage({
    locale: 'en-US', ignoreHTTPSErrors: true, hasTouch: true, viewport: {width: 320, height: 480},
  })
  page.setDefaultTimeout(10000)
  const joined = await page.request.post(url + '/api/games/' + fixtureId(1) + '/teams/' + fixtureId(3) + '/join',
    {data: {pin: project.settings('team-pins.env').PARTY_GUESTS_PIN}})
  assert.equal(joined.status(), 200)
  const payloads = []
  await page.exposeFunction('recordPhoto', data => payloads.push(Buffer.from(data.split(',')[1], 'base64')))
  await page.addInitScript(() => {
    const send = globalThis.fetch
    globalThis.fetch = async (url, options) => {
      if (options?.method === 'PUT' && options.body instanceof Blob) {
        const reader = new globalThis.FileReader()
        const loaded = new Promise(resolve => { reader.onload = resolve })
        reader.readAsDataURL(options.body)
        await loaded
        await globalThis.recordPhoto(reader.result)
      }
      return send(url, options)
    }
  })
  // Resource Timing distinguishes cached bytes from a 304. Avoid routing
  // here because Playwright turns off HTTP caching when routes are active.
  const decoder = /\/assets\/libheif-bundle-[\w-]+\.mjs/
  const responses = []
  page.on('response', response => {
    if (decoder.test(response.url())) responses.push(response)
  })
  async function decoderTimings() {
    const read = () => globalThis.performance.getEntriesByType('resource')
      .map(({name, transferSize, encodedBodySize}) => ({name, transferSize, encodedBodySize}))
    const resources = await Promise.all([page, ...page.workers()].map(target => target.evaluate(read)))
    return resources.flat().filter(entry => decoder.test(entry.name))
  }
  const writes = []
  page.on('request', request => {
    if (request.method() === 'PUT') writes.push(request)
  })
  await page.goto(url + '/?game=' + fixtureId(1))
  await page.evaluate(() => { globalThis.document.documentElement.style.fontSize = '125%' })
  await page.getByRole('main').getByRole('link').first().click()
  await page.getByRole('link', {name: 'Upload', exact: true}).click()
  const input = page.getByLabel('Choose from library')
  const status = page.getByRole('status')
  const ready = status.getByText('Ready to upload')
  await input.setInputFiles({...portrait, buffer: await readFile('prototype-assets/board-en-preview.png')})
  await ready.waitFor()
  assert.deepEqual(await decoderTimings(), [])
  assert.equal(responses.length, 0)
  const pending = page.waitForRequest(decoder)
  await input.setInputFiles({...portrait, name: 'first.heic'})
  await pending
  await input.setInputFiles({...portrait, name: 'second.heif', mimeType: 'image/heif'})
  await ready.waitFor()
  await input.setInputFiles(portrait)
  await ready.waitFor()
  const cold = await decoderTimings()
  console.log('Cold decoder', cold)
  assert.equal(cold.length, 1)
  assert.ok(cold[0].transferSize > 0)
  assert.equal(new URL(cold[0].name).origin, url)
  assert.equal(responses.length, 1)
  assert.match(await responses[0].headerValue('cache-control') ?? '', /immutable/)
  await page.reload()
  await input.setInputFiles(portrait)
  await ready.waitFor()
  const warm = await decoderTimings()
  console.log('Warm decoder', warm)
  assert.equal(warm.length, 1)
  assert.equal(warm[0].transferSize, 0)
  assert.equal(warm[0].encodedBodySize, cold[0].encodedBodySize)
  assert.equal(writes.length, 0)
  const accepted = page.waitForResponse('**/accept')
  await page.getByRole('button', {name: 'Upload', exact: true}).tap()
  assert.equal((await (await accepted).json()).state, 'accepted')
  assert.equal(payloads.length, 1)
  const [jpeg] = payloads
  assert.ok(!jpeg.equals(portrait.buffer))
  assert.ok(jpeg.length <= 2097152)
  const transfer = writes.find(request => new URL(request.url()).port === project.env.BINGO_PHONE_STORAGE_PORT)
  assert.equal(Number(await transfer.headerValue('content-length')), jpeg.length)
  assert.equal(await transfer.headerValue('content-type'), 'image/jpeg')
  const photo = sharp(jpeg)
  const {format, width, height, exif, xmp, iptc} = await photo.metadata()
  console.log(portrait.name, portrait.buffer.length, '→', jpeg.length, 'bytes', width + '×' + height)
  assert.deepEqual([format, width, height], ['jpeg', 64, 96])
  assert.deepEqual([exif, xmp, iptc], [undefined, undefined, undefined])
  const pixels = await photo.removeAlpha().raw().toBuffer()
  assert.ok(pixels[0] > 230 && pixels.at(-1) > 230, 'Red above blue after clockwise rotation')

  // Routing is confined to the interrupted-download case. Repeat the
  // same selection without a page reload or returning to the file picker.
  await page.getByRole('button', {name: 'Close', exact: true}).click()
  await page.getByRole('main').getByRole('link').nth(1).click()
  await page.getByRole('link', {name: 'Upload', exact: true}).click()
  let downloads = 0
  await page.route(decoder, route => ++downloads === 1 ? route.abort('failed') : route.continue())
  await page.reload()
  const before = writes.length
  await input.setInputFiles(portrait)
  await status.getByText(/Check your connection/).waitFor()
  await page.getByRole('button', {name: 'Retry preparation', exact: true}).waitFor()
  await page.getByRole('button', {name: 'Español', exact: true}).click()
  await status.getByText(/Comprueba tu conexión/).waitFor()
  assert.ok((await status.innerText()).includes(portrait.name))
  await page.getByRole('button', {name: 'Reintentar preparación', exact: true}).click()
  await status.getByText('Lista para subir').waitFor()
  assert.equal(downloads, 2)
  assert.equal(writes.length, before)
  const library = page.getByLabel('Elegir de la galería')
  await library.setInputFiles({...portrait, buffer: portrait.buffer.subarray(0, 40)})
  await status.getByText(/No se pudo abrir la imagen/).waitFor()
  const submit = page.getByRole('button', {name: 'Subir', exact: true})
  assert.ok(await submit.isDisabled())
  await library.setInputFiles(portrait)
  await status.getByText('Lista para subir').waitFor()
  assert.equal(downloads, 2)
  assert.equal(writes.length, before)
  const retry = page.waitForResponse('**/accept')
  await submit.tap()
  assert.equal((await (await retry).json()).state, 'accepted')
  assert.deepEqual(payloads[1], jpeg)
})
