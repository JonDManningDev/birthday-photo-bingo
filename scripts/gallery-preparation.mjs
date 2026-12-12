import sharp from 'sharp'
import assert from 'node:assert/strict'

export async function checkPreparation({page, browser, join, files, attempts, payloads, inspectPhoto}) {
  const button = name => page.getByRole('button', {name, exact: true})
  const tile = index => page.getByRole('main').getByRole('link').nth(index)
  const library = page.getByLabel('Choose from library')
  const status = page.getByRole('status')
  const initial = attempts.length
  const select = file => library.setInputFiles({name: file.name, mimeType: file.name.endsWith('.jpg') ? 'image/jpeg' : 'image/png', buffer: file.buffer})
  async function open(index) {
    await tile(index).click()
    await page.getByRole('link', {name: 'Upload', exact: true}).click()
  }

  // A cold worker script may be slow to arrive over cellular. Keep the real
  // codec and the app running while the browser waits for the script.
  await button('English').click()
  await page.reload()
  await page.evaluate(() => { globalThis.document.documentElement.style.fontSize = '125%' })
  const boardUrl = page.url()
  await open(5)
  const loaded = Promise.withResolvers()
  const stall = async route => {
    await loaded.promise
    await route.continue()
  }
  await page.route('**/*.js', stall)
  try {
    await select(files[3])
    await status.getByText('Preparing photo…').waitFor()
    await button('Upload').click()
    await page.getByRole('link', {name: 'Select or retake photo'}).waitFor()
    await button('Close').click()
    await open(6)
    await select(files[4])
    await status.getByText('Preparing photo…').waitFor()
    await button('Close').click()
    await tile(5).click()
    await status.getByText(/transparent.png/).waitFor()
    assert.ok(await button('Upload').isDisabled())
    await select(files[1])
    await status.getByText(/stress.png/).waitFor()
    assert.ok(await button('Upload').isEnabled())
    assert.equal(attempts.length, initial)

    // Another tab shares the device conversion queue. Reloading that tab
    // loses its unprepared selection before the first page can finish.
    const tab = await page.context().newPage()
    tab.setDefaultTimeout(10000)
    const requests = []
    tab.on('request', request => {
      if (request.method() === 'PUT') requests.push(request)
    })
    await tab.goto(boardUrl)
    await tab.getByRole('main').getByRole('link').nth(9).click()
    await tab.getByRole('link', {name: 'Upload'}).click()
    await tab.getByLabel('Choose from library').setInputFiles({name: 'draft.png', mimeType: 'image/png', buffer: files[3].buffer})
    await tab.getByRole('button', {name: 'Upload'}).click()
    await tab.getByRole('status').getByText('Preparing photo…').waitFor()
    await tab.reload()
    await tab.getByRole('link', {name: 'Upload'}).click()
    await tab.getByText('No image selected').waitFor()
    assert.equal(requests.length, 0)
    await tab.close()
    await page.bringToFront()

    await button('Close').click()
    await open(10)
    await select(files[4])
    await button('Upload').click()
    await page.getByRole('link', {name: 'Select or retake photo'}).waitFor()
    const teammate = await browser.newPage({locale: 'en-US', ignoreHTTPSErrors: true})
    teammate.setDefaultTimeout(10000)
    await join(teammate)
    await teammate.goto(page.url())
    await teammate.getByRole('link', {name: 'Upload'}).click()
    await teammate.getByLabel('Choose from library').setInputFiles({name: 'winner.png', mimeType: 'image/png', buffer: files[3].buffer})
    const winner = teammate.waitForResponse('**/accept')
    await teammate.getByRole('button', {name: 'Upload'}).click()
    assert.equal((await (await winner).json()).state, 'accepted')
    await teammate.close()
    await page.getByText('✓ Complete', {exact: true}).waitFor()
    await button('Close').click()
    await tile(5).click()
  } finally {
    loaded.resolve()
  }
  await status.getByText('Ready to upload').waitFor()
  await page.unroute('**/*.js', stall)
  assert.equal(attempts.length, initial)
  const space = () => new URLSearchParams(new URL(page.url()).hash.slice(1)).get('space')
  const target = space()
  const accepted = page.waitForResponse('**/accept')
  await button('Upload').click()
  assert.equal((await (await accepted).json()).boardSpaceId, target)
  assert.equal(attempts.length, initial + 1)
  await inspectPhoto(files[1], payloads[initial])
  await button('Close').click()
  await tile(6).click()
  await status.getByText(/board.png/).waitFor()
  await status.getByText('Ready to upload').waitFor()

  // Hold the signed upload while preparing the next camera image.
  const previous = space()
  const uploading = Promise.withResolvers()
  const resume = Promise.withResolvers()
  await page.exposeFunction('holdTransfer', () => {
    uploading.resolve()
    return resume.promise
  })
  await page.evaluate(() => {
    const send = globalThis.fetch
    globalThis.fetch = async (...args) => {
      if (args[1]?.method === 'PUT' && args[1].body instanceof Blob) {
        globalThis.fetch = send
        await globalThis.holdTransfer()
      }
      return send(...args)
    }
  })
  const transferred = page.waitForResponse('**/accept')
  await button('Upload').click()
  await uploading.promise
  await button('Party Guests').click()
  assert.ok(await button('Leave team').isDisabled())
  await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click()
  await button('Close').click()
  await open(8)
  const next = space()
  const high = {name: 'high.jpg', size: [1024, 2048], buffer: await sharp({
    create: {width: 12000, height: 6000, channels: 3, background: 'red'},
  }).withMetadata({orientation: 6}).jpeg().toBuffer()}
  await select(high)
  await status.getByText('Ready to upload').waitFor()
  const uploadTop = () => button('Upload').evaluate(node => node.offsetTop)
  const readyTop = await uploadTop()
  resume.resolve()
  assert.equal((await (await transferred).json()).boardSpaceId, previous)
  await inspectPhoto(files[4], payloads[initial + 1])
  await select({name: 'oops.jpg', buffer: Buffer.from('bad')})
  await status.getByText(/could not be opened/).waitFor()
  assert.equal(await uploadTop(), readyTop)
  await button('Español').click()
  await status.getByText(/Elige o toma otra foto/).waitFor()
  await button('English').click()
  await select(high)
  await status.getByText('Ready to upload').waitFor()
  const large = page.waitForResponse('**/accept')
  await button('Upload').click()
  assert.equal((await (await large).json()).boardSpaceId, next)
  await inspectPhoto(high, payloads[initial + 2])
  assert.equal(attempts.length, initial + 3)

  await button('Close').click()
  await open(9)
  const big = {name: 'big.png', size: [2048, 1536], buffer: await sharp({
    create: {width: 4096, height: 3072, channels: 3, background: 'blue'},
  }).png({compressionLevel: 0}).toBuffer()}
  assert.ok(big.buffer.length > 32 * 1024 * 1024)
  const last = space()
  await select(big)
  await status.getByText('Ready to upload').waitFor()
  const final = page.waitForResponse('**/accept')
  await button('Upload').click()
  assert.equal((await (await final).json()).boardSpaceId, last)
  await inspectPhoto(big, payloads[initial + 3])
  assert.equal(attempts.length, initial + 4)

  // A constrained browser without workers cannot allocate a full bitmap
  // for a large camera file. Leave all bounded decoding paths available.
  await page.addInitScript(() => {
    globalThis.Worker = undefined
    const decode = globalThis.createImageBitmap
    globalThis.createImageBitmap = (source, options, ...args) => {
      if (source instanceof Blob && source.size >= 32 * 1024 * 1024 && !options?.resizeWidth && !options?.resizeHeight) {
        throw new globalThis.DOMException('Out of memory', 'InvalidStateError')
      }
      return decode(source, options, ...args)
    }
  })
  await page.goto(boardUrl)
  await open(12)
  const portrait = files[0]
  const comment = Buffer.alloc(65537)
  comment.set([0xff, 0xfe, 0xff, 0xff])
  const withComments = Buffer.concat([portrait.buffer.subarray(0, 2), ...Array(512).fill(comment), portrait.buffer.subarray(2)])
  await select({...portrait, buffer: withComments})
  await status.getByText('Ready to upload').waitFor()
  const uploaded = page.waitForResponse('**/accept')
  await button('Upload').click()
  assert.equal((await (await uploaded).json()).state, 'accepted')
  await inspectPhoto({...portrait, buffer: withComments}, payloads[initial + 4])
}
