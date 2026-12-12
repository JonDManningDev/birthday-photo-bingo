import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import jsQR from 'jsqr'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {preview} from 'vite'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

const hosted = 'https://photos.example.test/'
const output = '.local/invitations'
const button = (page, name) => page.getByRole('button', {name, exact: true})

async function decode(file, expected) {
  const {data, info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject: true})
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height)
  assert.ok(code, 'No QR code in ' + file)
  assert.equal(code.data, expected)
  return code.data
}

async function share(page, expected, phase) {
  const spanish = expected !== hosted
  const prefix = join(output, (spanish ? 'gateway-' : 'hosted-') + phase)
  const open = button(page, spanish ? 'Compartir juego' : 'Share game')
  await open.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText(expected, {exact: true}).waitFor()
  if (phase === 'waiting') {
    // Simulate a browser that prohibits clipboard writes, then restore the real clipboard.
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {configurable: true, value: undefined}) })
    await button(dialog, spanish ? 'Copiar enlace' : 'Copy link').click()
    await dialog.getByText(spanish ? /manualmente/ : /manually/).waitFor()
    await page.evaluate(() => { delete navigator.clipboard })
  }
  await button(dialog, spanish ? 'Copiar enlace' : 'Copy link').click()
  const feedback = button(dialog, spanish ? 'Enlace copiado' : 'Link copied')
  await feedback.waitFor()
  assert.ok(await feedback.evaluate(el => el.getBoundingClientRect().bottom <= globalThis.innerHeight),
    'Copy confirmation should be visible on a short screen')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  const qr = dialog.getByRole('img')
  await qr.scrollIntoViewIfNeeded()
  await page.screenshot({path: prefix + '-screen.png'})
  const decoded = await decode(prefix + '-screen.png', expected)
  const download = page.waitForEvent('download')
  await button(dialog, spanish ? 'Descargar código QR' : 'Download QR code').click()
  const png = prefix + '.png'
  await (await download).saveAs(png)
  const meta = await sharp(png).metadata()
  assert.equal(meta.format, 'png')
  assert.ok(meta.width === meta.height && meta.width >= 1500)
  await decode(png, expected)

  // Drive the control, then let Chrome's PDF engine use the same print styles.
  await page.evaluate(() => {
    globalThis.printCalled = false
    globalThis.print = () => { globalThis.printCalled = true }
  })
  await button(dialog, spanish ? 'Imprimir' : 'Print').click()
  assert.equal(await page.evaluate(() => globalThis.printCalled), true)
  await page.emulateMedia({media: 'print'})
  const text = await page.locator('body').innerText()
  assert.ok(text.includes(expected))
  assert.match(text, /Scan/)
  assert.match(text, /Escanea/)
  assert.doesNotMatch(text, /Host controls|Anfitrión|Private Crew|PIN|view=|game=|Copy link|Copiar enlace/i)
  const pdf = prefix + '.pdf'
  await page.pdf({path: pdf, format: spanish ? 'A4' : 'Letter', printBackground: true})
  assert.match(execFileSync('pdfinfo', [pdf], {encoding: 'utf8'}), /Pages:\s+1\s/)
  execFileSync('pdftoppm', ['-r', '150', '-png', '-singlefile', pdf, prefix + '-print'])
  await decode(prefix + '-print.png', expected)
  await page.emulateMedia({media: 'screen'})
  await button(dialog, spanish ? 'Cerrar' : 'Close').click()
  await dialog.waitFor({state: 'hidden'})
  assert.ok(await open.evaluate(el => el === el.ownerDocument.activeElement))
  return decoded
}

test('both invitations work before Start, during play and after End', async t => {
  for (const command of ['pdfinfo', 'pdftoppm']) {
    try {
      execFileSync(command, ['-v'], {stdio: 'ignore'})
    } catch {
      assert.fail('Install Poppler with ' + command + ' on PATH for invitation PDF verification.')
    }
  }
  mkdirSync(output, {recursive: true})
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  console.log('Chrome ' + browser.version() + ', 1024×900 en, 320×480 es with touch and 125% text')
  const project = disposableProject()
  t.after(project.cleanup)
  project.run('local:setup', 'pipe')
  const env = project.settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  const api = createApp(db, undefined, undefined, {...env, APP_URL: hosted})
  t.after(async () => { await api.close(); await db.destroy() })
  const address = await api.listen({host: '127.0.0.1', port: 0})
  const app = await preview({
    configFile: false, root: 'client',
    preview: {host: '127.0.0.1', port: 0, proxy: {'/api': address}},
  })
  t.after(() => app.close())
  const origin = 'http://127.0.0.1:' + app.httpServer.address().port

  async function visit(url, mobile = false) {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true, hasTouch: mobile, locale: 'en-US',
      viewport: mobile ? {width: 320, height: 480} : {width: 1024, height: 900},
    })
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(url).origin})
    const page = await context.newPage()
    page.setDefaultTimeout(7000)
    if (mobile) await page.addInitScript(() => {
      globalThis.addEventListener('DOMContentLoaded', () => {
        globalThis.document.documentElement.style.fontSize = '125%'
      })
    })
    await page.goto(url)
    return page
  }

  const desktop = await visit(origin)
  await button(desktop, 'Sign in as host').click()
  await desktop.getByLabel('Team name').fill('Private Crew')
  await desktop.getByLabel('4-digit host PIN').fill(env.HOST_PIN)
  await button(desktop, 'Sign in').click()
  await share(desktop, hosted, 'waiting')

  project.env.APP_URL = hosted
  const gateway = await startPhoneGateway(t, project) + '/'
  const phone = await visit(gateway, true)
  await phone.getByRole('button', {name: /Private Crew/}).click()
  await button(phone, 'Continue').click()
  await phone.getByLabel('4-digit host PIN').fill(env.HOST_PIN)
  await button(phone, 'Join team').click()
  await button(phone, 'Share game').waitFor()
  await button(phone, 'Español').click()
  const decoded = await share(phone, gateway, 'waiting')
  const guest = await visit(decoded)
  await button(guest, 'Create a team').click()
  await guest.getByLabel('Team name').fill('Visitors')
  await guest.getByLabel('4-digit team PIN').fill('0012')
  await guest.getByLabel('Confirm PIN').fill('0012')
  await button(guest, 'Create team').click()
  await guest.getByText('Waiting for the host').waitFor()
  const returning = await guest.context().newPage()
  await returning.goto(decoded)
  await returning.getByText('Waiting for the host').waitFor()
  assert.equal(await button(returning, 'Share game').count(), 0)

  await button(desktop, 'Review & start').click()
  await button(desktop, 'Start game').click()
  await button(desktop, 'End game').waitFor()
  await share(desktop, hosted, 'playing')
  await phone.reload()
  await button(phone, 'Terminar juego').waitFor()
  await share(phone, gateway, 'playing')
  await button(desktop, 'End game').click()
  await button(desktop, 'End scoring').click()
  await button(desktop, 'Refresh').waitFor()
  await share(desktop, hosted, 'ended')
  await phone.reload()
  await button(phone, 'Actualizar').waitFor()
  await share(phone, gateway, 'ended')
})
