import assert from 'node:assert/strict'
import {test} from 'node:test'
import pg from 'pg'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {fixtureId} from '../server/src/database/fixture.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

test('guests can open the gallery throughout a failed thumbnail and its repair', async t => {
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  project.run('local:seed', 'pipe')
  const url = await startPhoneGateway(t, project)
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  console.log('Chrome ' + browser.version())
  const settings = project.settings('services.env')
  async function join(team, pin) {
    const page = await browser.newPage({locale: 'en-US', ignoreHTTPSErrors: true, viewport: {width: 320, height: 480}})
    page.setDefaultTimeout(15000)
    const response = await page.request.post(url + '/api/games/' + fixtureId(1) + '/teams/' + fixtureId(team) + '/join',
      {data: {pin}})
    assert.equal(response.status(), 200)
    await page.goto(url + '/?game=' + fixtureId(1))
    await page.evaluate(() => { globalThis.document.documentElement.style.fontSize = '125%' })
    return page
  }
  const page = await join(3, project.settings('team-pins.env').PARTY_GUESTS_PIN)
  const button = name => page.getByRole('button', {name, exact: true})
  const buffer = await sharp({create: {width: 800, height: 400, channels: 3, background: 'red'}}).png().toBuffer()
  const accepts = []
  page.on('request', request => { if (request.url().endsWith('/accept')) accepts.push(request) })
  let id
  for (let index = 0; index < 4; index++) {
    if (index === 3) project.compose(['stop', 'worker'])
    await page.getByRole('main').getByRole('link').nth(index).click()
    await page.getByRole('link', {name: 'Upload', exact: true}).click()
    await page.getByLabel('Choose from library').setInputFiles({name: 'red.png', mimeType: 'image/png', buffer})
    const accepted = page.waitForResponse('**/accept')
    await button('Upload').click()
    const receipt = await (await accepted).json()
    assert.equal(receipt.score.pointsEarned, index === 3 ? 2 : 0)
    if (index < 3) await button('Close').click()
    else id = receipt.photoVersionId
  }
  await page.getByRole('dialog').getByText(/bonus point/).waitFor()
  await button('Keep playing').click()
  const open = button('Enlarge photo')
  await open.waitFor()
  const size = () => open.evaluate(node => [node.offsetWidth, node.offsetHeight])
  const frame = await size()
  async function inspectGallery() {
    for (const spanish of [false, true]) {
      if (spanish) await button('Español').click()
      const action = button(spanish ? 'Ampliar foto' : 'Enlarge photo')
      await page.getByText(spanish ? '✓ Completa' : '✓ Complete', {exact: true}).waitFor()
      assert.equal(await page.getByRole('dialog').count(), 0)
      const grant = page.waitForResponse('**/photos/' + id + '/large')
      await action.click()
      assert.equal((await grant).status(), 200)
      const image = page.getByRole('dialog').getByRole('img')
      await image.evaluate(node => node.decode())
      assert.deepEqual(await image.evaluate(node => [node.naturalWidth, node.naturalHeight]), [800, 400])
      await button(spanish ? 'Cerrar foto' : 'Close photo').click()
      assert.ok(await action.evaluate(node => node.ownerDocument.body.scrollWidth <= globalThis.innerWidth))
    }
    await button('English').click()
    assert.deepEqual(await size(), frame)
  }
  await open.getByText('Preparing thumbnail…').waitFor()
  await inspectGallery()

  // Block only the completion record in this disposable database, so the
  // real worker rolls back the thumbnail link and exhausts its final try.
  const owner = new pg.Client({connectionString: settings.MIGRATION_DATABASE_URL})
  const queue = new pg.Client({connectionString: settings.WORKER_DATABASE_URL})
  await owner.connect()
  try {
    await queue.connect()
    await owner.query(`alter table photo_processing_events add constraint interrupt_completion
      check (photo_version_id <> ${pg.escapeLiteral(id)} or event_type <> 'processing_completed') not valid`)
    await queue.query(`select graphile_worker.reschedule_jobs(
      array(select id from graphile_worker.jobs where key = $1), max_attempts := 1::smallint)`, ['process_photo:' + id])
    project.compose(['start', 'worker'])
    await open.getByText('Thumbnail unavailable').waitFor()
    await inspectGallery()
    await owner.query('alter table photo_processing_events drop constraint interrupt_completion')
  } finally {
    await queue.end()
    await owner.end()
  }

  const host = await join(2, settings.HOST_PIN)
  await host.getByRole('link', {name: 'Host controls'}).click()
  await host.getByText(/· Thumbnail failed/).waitFor()
  await host.getByRole('button', {name: 'Game log'}).click()
  const log = host.getByRole('list', {name: /Game log|Registro del juego/})
  await host.getByRole('combobox', {name: 'Event type'}).selectOption('processing_failed')
  await log.getByRole('button', {name: /Thumbnail failed/}).click()
  await log.getByText('Current preview · Unavailable').waitFor()
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByText(/· Falló la miniatura/).waitFor()
  await log.getByRole('button', {name: /Falló la miniatura/}).waitFor()
  assert.equal(await log.getByRole('img').count(), 0)

  project.compose(['stop', 'worker'])
  project.run('local:retry-photo', 'pipe', id)
  await button('Close').click()
  await page.getByRole('progressbar', {name: '4 of 16 spaces complete'}).waitFor()
  await page.getByText('2 points', {exact: true}).waitFor()
  await page.getByRole('main').getByRole('link').nth(3).click()
  await open.getByText('Preparing thumbnail…').waitFor()
  project.compose(['start', 'worker'])
  const thumbnail = open.locator('img')
  await thumbnail.evaluate(node => node.decode())
  assert.deepEqual(await thumbnail.evaluate(node => [node.naturalWidth, node.naturalHeight]), [320, 160])
  await inspectGallery()
  assert.equal(accepts.length, 4)
  await host.getByRole('button', {name: 'Actualizar registro'}).click()
  await log.getByText('Vista previa actual · Lista').waitFor()
  await log.getByRole('img').evaluate(image => image.decode())
  await host.getByRole('combobox', {name: 'Tipo de evento'}).selectOption('processing_retried')
  await log.getByRole('button', {name: /Reintento de miniatura en cola/}).waitFor()
  await host.getByRole('combobox', {name: 'Tipo de evento'}).selectOption('processing_completed')
  await log.getByRole('button', {name: /Miniatura lista/}).first().waitFor()
})
