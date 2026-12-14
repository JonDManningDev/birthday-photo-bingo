import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trial, trialBrowser } from './fixture.mjs'

test('the dashboard counts failed gallery requests and each retry only once', async t => {
  const {ca, url, origin} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'en'})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  const guest = await browser.newPage({locale: 'es'})
  guest.setDefaultTimeout(5000)
  await guest.route('**/api/gallery', route => route.abort(), {times: 2})
  await guest.goto(url)
  await host.getByText('Gallery failed').waitFor()
  await guest.getByRole('button', {name: 'Reintentar galería'}).click()
  await guest.getByRole('button', {name: 'Reintentar galería'}).click()
  await guest.getByText('Todavía no hay fotos.').waitFor()
  await host.getByText('Gallery recovered').waitFor()
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByText('Galería recuperada').waitFor()
  await host.getByText('Fallos · 2').waitFor()
  await host.getByText('Reintentos · 2').waitFor()
  await host.getByText('Fotos verificadas · 0').waitFor()
})

test('host sees a recovered connection without treating test trust as a live rehearsal', async t => {
  const {ca, url, origin} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 540}})
  host.setDefaultTimeout(6000)
  await host.goto(origin)
  const guest = await browser.newPage({locale: 'en'})
  await guest.route('**/api/connect', route => route.abort(), {times: 1})
  await guest.goto(url)
  await guest.getByRole('button', {name: 'Try again'}).click()
  await guest.getByText('Connected', {exact: true}).waitFor()
  const results = host.getByRole('region', {name: 'Trial results'})
  await results.getByText('Desktop · Chrome').waitFor()
  await results.getByText('Loopback · Test only').waitFor()
  await results.getByText('Connection', {exact: true}).waitFor()
  await results.getByText('Retries · 1').waitFor()
  await host.getByRole('button', {name: 'Español'}).click()
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  await host.getByText('Equipo local · Solo prueba').waitFor()
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('failed attempts and retries stay visible alongside the verified transfer and thumbnail', async t => {
  const {ca, url, origin} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 540}})
  host.setDefaultTimeout(7500)
  await host.goto(origin)
  const guest = await browser.newPage({locale: 'en'})
  guest.setDefaultTimeout(6000)
  await guest.goto(url)
  const library = guest.getByLabel('Choose from library')
  await library.setInputFiles({name: 'private.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken')})
  await guest.getByText(/could not be opened/i).waitFor()
  await guest.route('**/api/photos', route => route.abort(), {times: 1})
  await guest.route('**/api/photos/*/thumbnail', route => route.abort(), {times: 1})
  await guest.route('**/api/photos/*', route => route.abort(), {times: 1})
  await library.setInputFiles('prototype-assets/board-en-preview.png')
  await guest.getByRole('button', {name: 'Retry upload'}).click()
  await guest.getByRole('button', {name: 'Retry download'}).click()
  await guest.getByText(/Integrity verified/).waitFor()
  await guest.getByRole('button', {name: 'Retry thumbnail'}).click()
  await guest.getByRole('link', {name: 'Open photo 1'}).waitFor()
  const region = host.getByRole('region', {name: 'Trial results'})
  for (const outcome of ['Preparation failed', 'Upload failed', 'Download failed', 'Thumbnail failed',
    'Thumbnail displayed', 'Integrity verified', 'Verified photos · 1', 'Failures · 4', 'Retries · 3']) {
    await region.getByText(outcome, {exact: true}).waitFor()
  }
  assert.equal(await region.getByRole('img').count(), 0)
  await region.getByText('Integrity verified', {exact: true}).click()
  const metrics = region.getByLabel('Transfer measurements').filter({visible: true})
  const details = await metrics.innerText()
  assert.equal(details, await guest.getByLabel('Transfer measurements').innerText())
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByText('Fotos verificadas · 1').waitFor()
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('host can save a sanitized trial record without exporting the private dashboard', async t => {
  const {ca, url, origin} = await trial(t)
  const browser = await trialBrowser(t, ca)
  const host = await browser.newPage({locale: 'es'})
  host.setDefaultTimeout(6500)
  await host.goto(origin)
  const guest = await browser.newPage({locale: 'en'})
  await guest.goto(url)
  const receipt = guest.waitForResponse(url + '/api/photos')
  await guest.getByLabel('Choose from library').setInputFiles('prototype-assets/board-en-preview.png')
  const {id, stored} = await (await receipt).json()
  await host.getByText('Fotos verificadas · 1').waitFor()
  await host.getByText('Miniatura visible').waitFor()
  const [cookie] = await guest.context().cookies(url)
  const other = await browser.newPage()
  await other.goto(url)
  await other.getByText('No photos yet.').waitFor()
  const report = (page, payload) => page.evaluate(async body => (await fetch('/api/results', {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
  })).status, payload)
  assert.equal(await report(other, {stage: 'displayed', id, retries: 0}), 404)
  assert.equal(await report(guest, {stage: 'connection', retries: 0, browser: cookie.value,
    device: 'Desktop', dns: 'unavailable', connect: 'cached-or-reused', exchangeMs: 0}), 400)
  assert.equal(await report(guest, {stage: 'preparationFailed', retries: 0, filename: 'private.jpg'}), 400)
  const measurements = {originalBytes: 1200, preparedBytes: stored.bytes, compressionAttempts: 1,
    compressionMs: 12, uploadMs: 13, integrity: 'verified'}
  for (const invalid of [
    {stage: 'verified', id, measurements},
    {stage: 'verified', id, measurements: {...measurements, retrievalMs: 1, integrity: 'mismatch'}},
    {stage: 'preparationFailed', id},
    {stage: 'thumbnailFailed', id, measurements},
    {stage: 'galleryFailed', browser: 'Chrome'},
    {stage: 'connection', id, browser: 'Chrome', device: 'Desktop', dns: 1, connect: 1, exchangeMs: 1},
  ]) assert.equal(await report(guest, {...invalid, retries: 0}), 400)
  await guest.context().clearCookies()
  assert.equal(await report(guest, {stage: 'preparationFailed', retries: 0}), 401)
  assert.equal(await guest.evaluate(async () => (await fetch('/api/results')).status), 404)
  const [save] = await Promise.all([
    host.waitForEvent('download'),
    host.getByRole('button', {name: 'Guardar resultados'}).click(),
  ])
  const stream = await save.createReadStream()
  let json = ''
  for await (const chunk of stream) json += chunk
  const data = JSON.parse(json)
  assert.equal(data.trust, 'test-only')
  assert.equal(data.verified, 1)
  assert.equal(data.failures, 0)
  assert.equal(data.results.find(r => r.stage === 'verified').measurements.preparedBytes, stored.bytes)
  assert.equal(data.results.find(r => r.stage === 'displayed').photo, 1)
  const connection = data.results.find(r => r.stage === 'connection')
  for (const value of [connection.dns, connection.connect]) {
    assert.ok(value > 0 || value === 'cached-or-reused' || value === 'unavailable')
  }
  for (const secret of [id, cookie.value, stored.sha256, url, '127.0.0.1', 'board-en', 'Mozilla', 'PRIVATE KEY']) {
    assert.ok(!json.includes(secret))
  }
})
