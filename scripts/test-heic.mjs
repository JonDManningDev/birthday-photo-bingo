import {X509Certificate, createHash} from 'node:crypto'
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
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  project.run('local:seed', 'pipe')
  const url = await startPhoneGateway(t, project)
  // Allow just the disposable gateway's public key in Chrome. Ignoring TLS
  // errors through Playwright alone can leave worker scripts uncached.
  const cert = new X509Certificate(await readFile('.local/' + project.env.BINGO_LOCAL_PROJECT + '/phone-tls-127.0.0.1/server.pem'))
  const key = cert.publicKey.export({type: 'spki', format: 'der'})
  const browser = await chromium.launch({channel: 'chrome',
    args: ['--ignore-certificate-errors-spki-list=' + createHash('sha256').update(key).digest('base64')]})
  t.after(() => browser.close())
  console.log('Chrome ' + browser.version())
  const page = await browser.newPage({
    locale: 'en-US', ignoreHTTPSErrors: true, hasTouch: true, viewport: {width: 320, height: 480},
  })
  page.setDefaultTimeout(10000)
  const joined = await page.request.post(url + '/api/games/' + fixtureId(1) + '/teams/' + fixtureId(3) + '/join',
    {data: {pin: project.settings('team-pins.env').PARTY_GUESTS_PIN}})
  assert.equal(joined.status(), 200)
  // Playwright omits Blob bodies. Read a copy at fetch and let the signed PUT continue.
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
  const decoder = /\/assets\/[\w-]+\.mjs/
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
  await input.setInputFiles({name: 'native.jpg', mimeType: 'image/jpeg',
    buffer: await sharp('prototype-assets/board-en-preview.png').jpeg().toBuffer()})
  await ready.waitFor()
  // Even a .heic name must try the browser's native path first.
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
  const {format, width, height, exif, xmp, iptc, icc} = await photo.metadata()
  console.log(portrait.name, portrait.buffer.length, '→', jpeg.length, 'bytes', width + '×' + height)
  assert.deepEqual([format, width, height], ['jpeg', 64, 96])
  assert.deepEqual([exif, xmp, iptc, icc], [undefined, undefined, undefined, undefined])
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
  await page.evaluate(() => { globalThis.document.documentElement.style.fontSize = '125%' })
  const before = writes.length
  await input.setInputFiles(portrait)
  await status.getByText(/Check your connection/).waitFor()
  await page.getByRole('button', {name: 'Retry preparation', exact: true}).waitFor()
  const fits = () => status.evaluate(node => node.ownerDocument.body.scrollWidth <= globalThis.innerWidth)
  assert.ok(await fits())
  await page.getByRole('button', {name: 'Español', exact: true}).click()
  await status.getByText(/Comprueba tu conexión/).waitFor()
  assert.ok(await fits())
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

  // A larger, synthetic HEVC image has a red strip at the left,
  // a green center and a blue strip at the right, with no rotation.
  await page.getByRole('button', {name: 'Cerrar', exact: true}).click()
  await page.getByRole('main').getByRole('link').nth(2).click()
  await page.getByRole('link', {name: 'Subir', exact: true}).click()
  await page.unroute(decoder)
  const interrupted = Promise.withResolvers()
  await page.route(decoder, async route => {
    await interrupted.promise
    await route.abort('failed')
  }, {times: 1})
  await page.reload()
  const landscape = await readFile('server/test/fixtures/landscape-4032.heic')
  await library.setInputFiles({...portrait, name: 'landscape.HEIC', buffer: landscape})
  await submit.tap()
  interrupted.resolve()
  await page.getByRole('alert').filter({hasText: /Comprueba tu conexión/}).waitFor()
  const queued = page.waitForResponse('**/accept')
  await page.getByRole('button', {name: 'Reintentar subida', exact: true}).tap()
  assert.equal((await (await queued).json()).state, 'accepted')
  assert.equal(payloads.length, 3)
  const scaled = sharp(payloads[2])
  const meta = await scaled.metadata()
  console.log('Landscape HEIC', landscape.length, '→', payloads[2].length, 'bytes', meta.width + '×' + meta.height)
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 2048, 1536])
  assert.deepEqual([meta.exif, meta.xmp, meta.iptc, meta.icc], [undefined, undefined, undefined, undefined])
  assert.ok(payloads[2].length <= 2097152)
  const rgb = await scaled.removeAlpha().raw().toBuffer()
  assert.ok(rgb[0] > 230 && rgb[1024 * 3 + 1] > 230 && rgb.at(-1) > 230)
  await page.getByRole('button', {name: 'Cerrar', exact: true}).click()
  await page.getByRole('progressbar', {name: /^3 de 16/}).waitFor()
  await page.close()
})
