import {checkPreparation} from './gallery-preparation.mjs'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {fixtureId} from '../server/src/database/fixture.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

// Each digit in this 16×16 tile gives the RGB bits of one pixel. Search
// over binary color patterns found this one still exceeds 2 MiB at 75%
// in Chrome when repeated at 1600². No encoder or byte count is mocked.
async function stressPhoto() {
  const colors = [
    '1704663777373174176266101133117471777655407777227607675560767722',
    '1666600061316711470700010011677777116007110067117717767111100710',
    '6067663071674153227630331370447576606766746600047636767344660044',
    '0111777077001700060006734716777047550022417344364650642277767676',
  ].join('')
  const pixels = Buffer.alloc(16 * 16 * 3)
  for (let i = 0; i < colors.length; i++) {
    for (let channel = 0; channel < 3; channel++) pixels[i * 3 + channel] = colors[i] & (1 << channel) ? 255 : 0
  }
  const tile = await sharp(pixels, {raw: {width: 16, height: 16, channels: 3}}).png().toBuffer()
  return sharp({create: {width: 1600, height: 1600, channels: 3, background: 'white'}})
    .composite([{input: tile, tile: true, gravity: 'northwest'}]).png().toBuffer()
}

async function fixtures() {
  const portrait = await sharp({create: {width: 3072, height: 1536, channels: 3, background: 'red'}})
    .composite([{input: {create: {width: 380, height: 1536, channels: 3, background: 'blue'}}, gravity: 'east'}])
    .withMetadata({orientation: 6})
    .withExifMerge({IFD3: {GPSLatitudeRef: 'N', GPSLatitude: '20/1 10/1 30/1'}})
    .jpeg().toBuffer()
  const transparent = await sharp({create: {width: 128, height: 64, channels: 4, background: '#00000000'}})
    .composite([{input: {create: {width: 48, height: 48, channels: 3, background: 'red'}}}]).png().toBuffer()
  let seed = 42
  const pixels = Buffer.alloc(2048 * 1536 * 3)
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const landscape = await sharp(pixels, {raw: {width: 2048, height: 1536, channels: 3}}).png().toBuffer()
  return [
    {name: 'portrait.jpg', buffer: portrait, size: [1024, 2048], early: true},
    {name: 'stress.png', buffer: await stressPhoto(), size: [1440, 1440]},
    {name: 'landscape.png', buffer: landscape, size: [2048, 1536], early: true},
    {name: 'transparent.png', buffer: transparent, size: [128, 64]},
    {name: 'board.png', buffer: await readFile('prototype-assets/board-en-preview.png'), size: [390, 740]},
  ]
}

async function inspectPhoto({name, buffer, size}, jpeg) {
  assert.ok(!buffer.equals(jpeg))
  assert.ok(jpeg.length <= 2097152)
  const photo = sharp(jpeg)
  const {format, width, height, exif, xmp, iptc, icc} = await photo.metadata()
  console.log(name, buffer.length, '→', jpeg.length, 'bytes', width + '×' + height)
  assert.equal(format, 'jpeg')
  assert.deepEqual([exif, xmp, iptc, icc], [undefined, undefined, undefined, undefined])
  assert.deepEqual([width, height], size)
  const pixels = await photo.removeAlpha().raw().toBuffer()
  const pixel = (x, y) => pixels.subarray(3 * (y * width + x), 3 * (y * width + x + 1))
  if (name === 'portrait.jpg') {
    assert.ok(pixel(20, 20)[0] > 240 && pixel(20, height - 20)[2] > 240, 'Red above blue after clockwise rotation')
  }
  if (name === 'transparent.png') {
    assert.ok(pixel(5, 5).every(value => value > 245))
    assert.ok(pixel(64, 32)[1] < 10 && pixel(64, 32)[0] > 240)
  }
}

test('guests submit only the prepared JPEG from the board', async t => {
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  console.log('Chrome ' + browser.version())
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  project.run('local:seed', 'pipe')
  const url = await startPhoneGateway(t, project)
  const context = await browser.newContext({
    locale: 'en-US', ignoreHTTPSErrors: true, hasTouch: true, viewport: {width: 320, height: 480},
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const join = async guest => {
    const joined = await guest.request.post(url + '/api/games/' + fixtureId(1) + '/teams/' + fixtureId(3) + '/join',
      {data: {pin: project.settings('team-pins.env').PARTY_GUESTS_PIN}})
    assert.equal(joined.status(), 200)
  }
  await join(page)
  // Playwright omits Blob bodies from request.postDataBuffer(). Read a copy
  // at the browser network boundary and let the real signed PUT continue.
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
  await page.goto(url + '/?game=' + fixtureId(1))
  await page.evaluate(() => { globalThis.document.documentElement.style.fontSize = '125%' })

  const transfers = []
  const attempts = []
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().includes('/photo-upload-attempts/')) attempts.push(request)
    if (request.method() === 'PUT' && new URL(request.url()).port === project.env.BINGO_PHONE_STORAGE_PORT) {
      transfers.push(request)
    }
  })
  const button = name => page.getByRole('button', {name, exact: true})
  const files = await fixtures()
  for (const [index, file] of files.entries()) {
    if (index === 2) await button('Español').click()
    const spanish = index >= 2
    const label = spanish ? 'Subir' : 'Upload'
    const status = page.getByRole('status')
    const upload = button(label)
    await page.getByRole('main').getByRole('link').nth(index).click()
    await page.getByRole('link', {name: label, exact: true}).click()
    const input = page.getByLabel(index === 0 ? 'Take a photo' : spanish ? 'Elegir de la galería' : 'Choose from library')
    if (index === 0) {
      const before = await page.evaluate(() => globalThis.indexedDB.databases())
      await input.setInputFiles({name: 'draft.png', mimeType: 'image/png', buffer: files[3].buffer})
      await status.getByText('Ready to upload').waitFor()
      assert.equal(attempts.length, 0)
      assert.equal(transfers.length, 0)
      assert.deepEqual(await page.evaluate(() => globalThis.indexedDB.databases()), before)
    }
    if (index === 1) {
      await input.setInputFiles({name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image')})
      await status.getByText(/could not be opened/).waitFor()
      assert.ok(await upload.isDisabled())
    }
    // Observe even a very brief announcement. Click twice as soon as it
    // appears, before the image can finish, without delaying any codec.
    await status.evaluate((node, {early, control}) => {
      const observer = new globalThis.MutationObserver(() => {
        globalThis.announcement = node.innerText
        observer.disconnect()
        if (early) {
          control.click()
          control.click()
        }
      })
      observer.observe(node, {childList: true, characterData: true, subtree: true})
    }, {early: file.early, control: await upload.elementHandle()})
    const accepted = page.waitForResponse('**/accept')
    await input.setInputFiles({name: file.name, buffer: file.buffer,
      mimeType: file.name.endsWith('.png') ? 'image/png' : 'image/jpeg'})
    if (!file.early) {
      await status.getByText(spanish ? 'Lista para subir' : 'Ready to upload').waitFor()
      assert.ok(await status.evaluate(node => node.ownerDocument.body.scrollWidth <= globalThis.innerWidth))
      assert.equal(transfers.length, index)
      await upload.tap()
    }
    const receipt = await (await accepted).json()
    assert.equal(receipt.state, 'accepted')
    assert.equal(receipt.score.pointsEarned, index === 3 ? 2 : 0)
    const announcement = await page.evaluate(() => globalThis.announcement)
    assert.ok(announcement.includes(file.name))
    assert.ok(announcement.includes(spanish ? 'Preparando foto…' : 'Preparing photo…'))
    assert.equal(attempts.length, index + 1)
    assert.equal(transfers.length, index + 1)
    const jpeg = payloads[index]
    assert.equal(Number(await transfers[index].headerValue('content-length')), jpeg.length)
    assert.equal(await transfers[index].headerValue('content-type'), 'image/jpeg')
    await inspectPhoto(file, jpeg)
    if (index === 3) {
      await page.getByRole('dialog').getByText(/punto extra/).waitFor()
      await button('Seguir jugando').click()
    }
    await button(spanish ? 'Cerrar' : 'Close').click()
    await page.getByRole('progressbar', {name: new RegExp('^' + (index + 1) + ' (of|de) 16')}).waitFor()
  }
  await page.getByText('2 puntos', {exact: true}).waitFor()
  await checkPreparation({page, browser, join, files, attempts, payloads, inspectPhoto})
})
