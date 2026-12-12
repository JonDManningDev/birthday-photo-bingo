import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {captureGalleryTransfers} from './gallery-transfers.mjs'
import {fixtureId} from '../server/src/database/fixture.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

test('guests can recover interrupted gallery submissions from their own device session', async t => {
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  project.run('local:seed', 'pipe')
  const url = await startPhoneGateway(t, project)
  const home = url + '/?game=' + fixtureId(1)
  const base = url + '/api/games/' + fixtureId(1)
  const options = {locale: 'en-US', ignoreHTTPSErrors: true, viewport: {width: 320, height: 480}}
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  async function signIn(guest) {
    const joined = await guest.request.post(base + '/teams/' + fixtureId(3) + '/join',
      {data: {pin: project.settings('team-pins.env').PARTY_GUESTS_PIN}})
    assert.equal(joined.status(), 200)
  }
  async function join(guest) {
    await signIn(guest)
    await guest.goto(home)
  }
  const payloads = await captureGalleryTransfers(page)
  await join(page)
  const button = (name, guest = page) => guest.getByRole('button', {name, exact: true})
  const file = {name: 'recovery.png', mimeType: 'image/png', buffer: await readFile('prototype-assets/board-en-preview.png')}
  async function upload(index, guest = page, spanish = false) {
    const label = spanish ? 'Subir' : 'Upload'
    await guest.getByRole('main').getByRole('link').nth(index).click()
    await guest.getByRole('link', {name: label, exact: true}).click()
    await guest.getByLabel(spanish ? 'Elegir de la galería' : 'Choose from library').setInputFiles(file)
    await guest.getByText(spanish ? 'Lista para subir' : 'Ready to upload').waitFor()
    await button(label, guest).click()
  }
  const api = '**/photo-upload-attempts/*'
  const operations = []
  page.on('request', request => {
    if (request.url().includes('/photo-upload-attempts/')) operations.push(request.method() + ' ' + request.url().split('/').at(-1))
    if (request.method() === 'PUT' && new URL(request.url()).port === project.env.BINGO_PHONE_STORAGE_PORT) operations.push('bytes')
  })

  await t.test('reload before the first grant checks the original attempt then sends one JPEG', async () => {
    await page.route(api, route => route.abort(), {times: 1})
    await upload(0)
    await button('Retry upload').waitFor()
    const id = operations[0].split(' ')[1]
    const accepted = page.waitForResponse('**/accept', {timeout: 5000})
    await page.reload()
    assert.equal((await (await accepted).json()).attemptId, id)
    assert.deepEqual(operations, ['PUT ' + id, 'GET ' + id, 'PUT ' + id, 'bytes', 'POST accept'])
  })

  await t.test('storage denial warns in both languages and reconnect still sends the JPEG', async () => {
    await button('Close').click()
    await page.evaluate(() => {
      const original = globalThis.IDBObjectStore.prototype.put
      globalThis.IDBObjectStore.prototype.put = function () {
        globalThis.IDBObjectStore.prototype.put = original
        this.transaction.abort()
        throw new globalThis.DOMException('Quota exceeded', 'QuotaExceededError')
      }
    })
    await page.route(api, route => route.abort(), {times: 1})
    await upload(1)
    await button('Retry upload').waitFor()
    await page.getByText(/Keep the app open/).waitFor({timeout: 1500})
    await button('Español').click()
    await page.getByText(/Mantén la aplicación abierta/).waitFor()
    const accepted = page.waitForResponse('**/accept')
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event('online')))
    assert.equal((await (await accepted).json()).state, 'accepted')
    await page.getByText(/Mantén la aplicación abierta/).waitFor({state: 'hidden'})
  })

  async function storedPhotos() {
    return page.evaluate(async () => {
      const read = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const entries = []
      for (const {name} of await globalThis.indexedDB.databases()) {
        const db = await read(globalThis.indexedDB.open(name))
        for (const store of db.objectStoreNames) {
          const rows = await read(db.transaction(store).objectStore(store).getAll())
          for (const row of rows) {
            for (const value of Object.values(row)) {
              if (value instanceof globalThis.Blob) entries.push(value.type)
            }
          }
        }
        db.close()
      }
      return entries
    })
  }
  await t.test('a copy expires after 24 hours even if the page was closed', async () => {
    await button('English').click()
    await button('Close').click()
    await page.route(api, route => route.abort(), {times: 1})
    await upload(4)
    await button('Retry upload').waitFor()
    assert.deepEqual(await storedPhotos(), ['image/jpeg'])
    const start = operations.length
    await page.clock.setFixedTime(new Date(Date.now() + 24 * 60 * 60 * 1000))
    await page.reload()
    await page.getByRole('alert').filter({hasText: /Select or retake your photo/}).waitFor({timeout: 2000})
    assert.deepEqual(await storedPhotos(), [])
    assert.equal(operations.length, start + 1)
    await page.clock.setFixedTime(new Date())
  })

  await t.test('confirmed session loss discards the JPEG before another member joins', async () => {
    await button('Close').click()
    await page.route(api, route => route.abort(), {times: 1})
    await upload(5)
    await button('Retry upload').waitFor()
    assert.deepEqual(await storedPhotos(), ['image/jpeg'])
    await page.context().clearCookies()
    await page.goto(home)
    await page.getByRole('alert').filter({hasText: /session has ended/}).waitFor()
    assert.deepEqual(await storedPhotos(), [])
    await join(page)
    await page.getByRole('progressbar').waitFor()
  })

  await t.test('retry from a stale tab cannot create an attempt under a new same-team cookie', async () => {
    await page.route(api, route => route.abort(), {times: 1})
    await upload(6)
    await button('Retry upload').waitFor()
    assert.deepEqual(await storedPhotos(), ['image/jpeg'])
    await page.context().clearCookies()
    await signIn(page)
    const start = operations.length
    const status = page.waitForResponse(api)
    await button('Retry upload').click()
    assert.equal((await (await status).json()).code, 'session_changed')
    await page.getByRole('link', {name: 'Upload', exact: true}).waitFor()
    assert.deepEqual(await storedPhotos(), [])
    assert.equal(operations.length, start + 1)
  })

  await t.test('successful departure removes an interrupted upload', async () => {
    await button('Close').click()
    await page.route(api, route => route.abort(), {times: 1})
    await upload(7)
    await button('Retry upload').waitFor()
    assert.deepEqual(await storedPhotos(), ['image/jpeg'])
    await button('Party Guests').click()
    await button('Leave team').click()
    await button('Leave on this device').click()
    await page.getByRole('heading', {name: 'Choose your team'}).waitFor()
    assert.deepEqual(await storedPhotos(), [])
    await join(page)
  })

  await t.test('a teammate wins before retry and the losing JPEG is discarded', async () => {
    await page.route(api, route => route.abort(), {times: 1})
    await upload(8)
    await button('Retry upload').waitFor()
    const other = await browser.newPage(options)
    await join(other)
    const winner = other.waitForResponse('**/accept')
    await upload(8, other)
    assert.equal((await (await winner).json()).state, 'accepted')
    await other.close()
    await page.bringToFront()
    await button('Close').click()
    const tile = page.getByRole('main').getByRole('link').nth(8)
    await tile.getByText(/Complete|teammate/).waitFor()
    await tile.click()
    assert.deepEqual(await storedPhotos(), [])
  })

  await t.test('a second tab waits for the same attempt instead of duplicating a transfer', async () => {
    await button('Close').click()
    const storage = 'https://127.0.0.1:' + project.env.BINGO_PHONE_STORAGE_PORT + '/**'
    const held = Promise.withResolvers()
    await page.route(storage, route => { held.resolve(route) }, {times: 1})
    await upload(10)
    const put = await held.promise
    const tab = await page.context().newPage()
    const uploads = []
    tab.on('request', request => {
      if (request.method() === 'PUT') uploads.push(request)
    })
    tab.setDefaultTimeout(5000)
    await tab.goto(home)
    await tab.getByRole('main').getByRole('link').nth(10).getByText('Uploading').waitFor()
    await button('Party Guests', tab).click()
    assert.ok(await button('Leave team', tab).isDisabled())
    await tab.getByRole('dialog').getByRole('button', {name: 'Close'}).click()
    await put.continue()
    await tab.getByRole('main').getByRole('link').nth(10).getByText(/Complete/).waitFor()
    await tab.close()
    await page.bringToFront()
    assert.equal(uploads.length, 0)
  })

  await t.test('reload after staging finishes from Garage without sending more bytes', async () => {
    await button('Close').click()
    await button('Español').click()
    await page.route('**/accept', route => route.abort(), {times: 1})
    await upload(2, page, true)
    await button('Reintentar subida').waitFor()
    const start = operations.length
    const accepted = page.waitForResponse('**/accept')
    await page.reload()
    const receipt = await (await accepted).json()
    assert.equal(receipt.state, 'accepted')
    assert.deepEqual(operations.slice(start), ['GET ' + receipt.attemptId, 'POST accept'])
  })

  await t.test('an earlier award survives a lost reply and End, the pending upload earns no points', async () => {
    await button('Cerrar').click()
    let original
    await page.route('**/accept', async route => {
      original = await (await route.fetch()).json()
      await route.abort()
    }, {times: 1})
    await upload(3, page, true)
    await button('Reintentar subida').waitFor()
    assert.equal(original.score.pointsEarned, 2)
    await button('Cerrar').click()
    await page.route(api, route => route.abort(), {times: 1})
    await upload(9, page, true)
    await button('Reintentar subida').waitFor()
    const host = await browser.newPage(options)
    const claim = await host.request.post(base + '/teams/' + fixtureId(2) + '/join',
      {data: {pin: project.settings('services.env').HOST_PIN}})
    assert.equal(claim.status(), 200)
    assert.equal((await host.request.post(base + '/host/end')).status(), 200)
    const start = operations.length
    const recovery = base + '/photo-upload-attempts/' + original.attemptId
    const restored = page.waitForResponse(recovery)
    // Headless tabs stay visible. Background the page as its receipt arrives.
    await page.route(recovery, async route => {
      const response = await route.fetch()
      await page.evaluate(() => {
        Object.defineProperty(globalThis.document, 'visibilityState', {value: 'hidden', configurable: true})
        globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange'))
      })
      await route.fulfill({response})
    }, {times: 1})
    const late = page.waitForResponse('**/accept')
    await page.reload()
    assert.deepEqual(await (await restored).json(), original)
    const receipt = await (await late).json()
    assert.equal(receipt.isScoringEligible, false)
    assert.equal(receipt.score, null)
    assert.equal(operations.slice(start).filter(op => op === 'bytes').length, 1)
    await page.getByRole('status').filter({hasText: /Foto agregada/}).waitFor()
    const tab = await context.newPage()
    await tab.goto(home)
    await tab.getByRole('dialog').getByText(/punto extra/).waitFor({timeout: 5000})
    await button('Seguir jugando', tab).click()
    await tab.close()
    const foreground = page.waitForResponse('**/boards/*')
    await page.evaluate(() => {
      delete globalThis.document.visibilityState
      globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange'))
    })
    await foreground
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.deepEqual(await storedPhotos(), [])
    await page.reload()
    await page.getByRole('status').filter({hasText: /Foto agregada/}).waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
  })

  await t.test('replacing an interrupted staged photo submits only the newly selected photo', async () => {
    await button('English').click()
    await button('Close').click()
    await page.route('**/accept', route => route.abort(), {times: 1})
    const grant = page.waitForResponse(api)
    await upload(11)
    await button('Retry upload').waitFor()
    const original = (await (await grant).json()).attemptId
    const start = operations.length
    await page.getByRole('link', {name: 'Select or retake photo'}).click()
    await page.getByLabel('Choose from library').setInputFiles({...file, name: 'replacement.png',
      buffer: await sharp(file.buffer).resize(78, 148).png().toBuffer()})
    await page.getByText('Ready to upload').waitFor()
    await button('Close').click()
    await page.getByRole('main').getByRole('link').nth(11).click()
    await page.getByText(/replacement.png/).waitFor()
    const refreshed = page.waitForResponse('**/boards/*')
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event('online')))
    await refreshed
    await page.getByText('Ready to upload').waitFor()
    const accepted = page.waitForResponse('**/accept')
    await button('Upload').click()
    const receipt = await (await accepted).json()
    assert.equal(receipt.state, 'accepted')
    assert.notEqual(receipt.attemptId, original)
    const jpeg = await sharp(payloads.at(-1)).metadata()
    assert.deepEqual([jpeg.format, jpeg.width, jpeg.height], ['jpeg', 78, 148])
    assert.deepEqual(operations.slice(start), ['PUT ' + receipt.attemptId, 'bytes', 'POST accept'])
    await page.getByRole('status').filter({hasText: /Photo added/}).waitFor()
    assert.deepEqual(await storedPhotos(), [])
  })

  await t.test('a delayed grant cannot send bytes after a board refresh confirms a teammate won', async () => {
    await button('Close').click()
    const other = await browser.newPage(options)
    await join(other)
    const held = Promise.withResolvers()
    await page.route(api, async route => {
      const response = await route.fetch()
      held.resolve(() => route.fulfill({response}))
    }, {times: 1})
    await upload(12)
    const release = await held.promise
    const start = operations.length
    const winner = other.waitForResponse('**/accept')
    await upload(12, other)
    assert.equal((await (await winner).json()).state, 'accepted')
    await other.close()
    await button('Close').click()
    const tile = page.getByRole('main').getByRole('link').nth(12)
    await tile.getByText(/Photo added|teammate/).waitFor()
    await release()
    await tile.getByText(/teammate/).waitFor()
    assert.equal(operations.slice(start).includes('bytes'), false)
    assert.deepEqual(await storedPhotos(), [])
  })

  for (const [index, spanish] of [[13, false], [14, true]]) {
    await t.test('a delayed storage failure leaves ' + (spanish ? 'Spanish board' : 'English detail') + ' controls in place', async () => {
      if (spanish) {
        await button('Close').click()
        await button('Español').click()
      }
      await page.evaluate(async () => {
        globalThis.document.documentElement.style.fontSize = '125%'
        await globalThis.document.fonts.ready
        const original = globalThis.IDBObjectStore.prototype.put
        globalThis.IDBObjectStore.prototype.put = function () {
          globalThis.IDBObjectStore.prototype.put = original
          const tx = this.transaction
          const handler = tx.onabort
          tx.onabort = event => { globalThis.failSave = () => handler.call(tx, event) }
          tx.abort()
        }
      })
      const grant = Promise.withResolvers()
      await page.route(api, route => { grant.resolve(route) }, {times: 1})
      await upload(index, page, spanish)
      if (spanish) await button('Cerrar').click()
      const control = spanish ? page.getByRole('progressbar') : button('Close')
      const top = () => control.evaluate(node => node.offsetTop)
      await page.waitForFunction(() => typeof globalThis.failSave === 'function')
      const before = await top()
      await page.evaluate(() => {
        globalThis.failSave()
        delete globalThis.failSave
      })
      const warning = page.getByText(spanish ? /Mantén la aplicación abierta/ : /Keep the app open/)
      await warning.waitFor()
      const warned = await top()
      const accepted = page.waitForResponse('**/accept')
      await (await grant.promise).continue()
      assert.equal((await (await accepted).json()).state, 'accepted')
      await warning.waitFor({state: 'hidden'})
      assert.equal(warned, before)
      assert.equal(await top(), before)
    })
  }
})
