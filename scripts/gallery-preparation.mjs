import sharp from 'sharp'
import assert from 'node:assert/strict'

export async function checkPreparation({page, files, attempts, payloads, inspectPhoto}) {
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
}
