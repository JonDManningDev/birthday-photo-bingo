import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {connectDatabase} from '../server/src/database/connect.ts'
import {fixtureId} from '../server/src/database/fixture.ts'
import {disposableProject} from './disposable-project.mts'
import {startPhoneGateway} from './test-phone-gateway.mjs'

const button = (page, name) => page.getByRole('button', {name, exact: true})
const link = (page, name) => page.getByRole('link', {name, exact: true})
const alert = (page, text) => page.getByRole('alert').filter({hasText: text}).waitFor()
const focused = locator => locator.evaluate(el => el === el.ownerDocument.activeElement)
const lobby = response => response.request().method() === 'GET' && response.url().endsWith('/teams')
const tiles = page => page.getByRole('main').getByRole('link')
const pin = '0037'
const replacement = '0042'

// Headless Chrome keeps background tabs visible. Dispatch the browser event explicitly.
async function visibility(page, state) {
  await page.evaluate(value => {
    Object.defineProperty(globalThis.document, 'visibilityState', {configurable: true, value})
    globalThis.document.dispatchEvent(new Event('visibilitychange'))
  }, state)
}

async function checkPolling(page) {
  const name = page.getByLabel(/Team name|Nombre del equipo/)
  const polls = []
  page.on('response', response => { if (lobby(response)) polls.push(Date.now()) })
  const start = Date.now()
  await button(page, /Create a team|Crear un equipo/).tap()
  await name.fill('Prim@s')
  const unchanged = await page.waitForResponse(lobby)
  const elapsed = polls[0] - start
  assert.ok(elapsed >= 4200 && elapsed < 8000, 'Expected a five-second refresh, got ' + elapsed + ' ms')
  console.log('Visible poll after ' + elapsed + ' ms')
  assert.equal(unchanged.status(), 304)
  assert.ok(await unchanged.request().headerValue('if-none-match'))
  await visibility(page, 'hidden')
  await delay(5300)
  assert.equal(polls.length, 1)
  const resumed = page.waitForResponse(lobby, {timeout: 2500})
  await visibility(page, 'visible')
  assert.equal((await resumed).status(), 304)
  assert.ok(await focused(name))
  assert.equal(await name.inputValue(), 'Prim@s')
}

// Move only this browser's expiry in the disposable database, then use normal browser navigation.
async function expire(page, project, host = false) {
  const base = new URL('/api/games/', page.url())
  const current = await page.request.get(base + 'current')
  const session = await page.request.get(base + (await current.json()).id + '/session')
  const {sessionId} = await session.json()
  assert.ok(sessionId)
  const db = connectDatabase(project.settings('services.env').DATABASE_URL)
  try {
    if (host) await db.updateTable('host_sessions').set({expires_at: new Date(0)}).where('team_session_id', '=', sessionId).execute()
    else await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', sessionId).execute()
  } finally {
    await db.destroy()
  }
  await page.reload()
}

// Hold the actual request and check the control's layout in its containing panel.
async function checkPending(page, action, path, message, error) {
  await page.evaluate(() => globalThis.document.fonts.ready)
  const bounds = target => target.evaluate(el => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight])
  const before = await bounds(action)
  const gate = Promise.withResolvers()
  await page.route(path, async route => {
    await gate.promise
    if (error === 'offline') await route.abort()
    else await route.continue()
  }, {times: 1})
  try {
    await action.click()
    await page.getByRole('status').filter({hasText: message}).waitFor({timeout: 3000})
    const pending = button(page, message)
    assert.ok(await pending.isDisabled())
    assert.deepEqual(await bounds(pending), before)
  } finally {
    gate.resolve()
  }
  if (error) {
    await alert(page, error === 'offline' ? /Check your connection|Revisa tu conexión/ : error)
    assert.deepEqual(await bounds(action), before)
  }
}

async function claim(page, secret, retry = false) {
  await button(page, /Sign in as host|Iniciar sesión como anfitrión/).click()
  await page.getByLabel(/Team name|Nombre del equipo/).fill('Fiesta')
  const field = page.getByLabel(/4-digit host PIN|PIN de anfitrión de 4/)
  const submit = button(page, /^(Sign in|Iniciar sesión)$/)
  if (retry) {
    await field.fill(secret === '0000' ? '0001' : '0000')
    await checkPending(page, submit, '**/host/claim', /Signing in…|Iniciando sesión…/, /Incorrect host PIN|PIN de anfitrión incorrecto/)
  }
  await field.fill(secret)
  await submit.click()
  await button(page, /Share game|Compartir juego/).waitFor()
}

async function create(page, team, check = false) {
  const name = page.getByLabel(/Team name|Nombre del equipo/)
  const field = page.getByLabel(/4-digit team PIN|PIN de 4 dígitos del equipo/)
  const confirm = page.getByLabel(/Confirm PIN|Confirma el PIN/)
  const submit = button(page, /Create team|Crear equipo/)
  if (check) {
    assert.equal(await name.inputValue(), 'Prim@s')
    assert.ok(await focused(name))
    await field.fill('00')
    await submit.click()
    await alert(page, /four-digit PIN|PIN de cuatro dígitos/)
    await field.fill(pin)
    await confirm.fill(replacement)
    await submit.click()
    await alert(page, /do not match|no coinciden/)
    await name.fill('fIESTA')
    await confirm.fill(pin)
    await checkPending(page, submit, '**/teams', /Creating…|Creando…/, /already taken|otro equipo/)
  } else {
    await button(page, /Create a team|Crear un equipo/).click()
    await field.fill(pin)
    await confirm.fill(pin)
  }
  await name.fill(team)
  await submit.click()
  await page.getByRole('status').filter({hasText: /footer.*Show PIN|pie.*Mostrar PIN/}).waitFor()
  await button(page, /Got it|Entendido/).click()
}

async function join(page, team, code, retry = false) {
  const row = button(page, team)
  if (retry) {
    await row.tap()
    await page.getByRole('heading', {name: /Join Primos\?|¿Quieres unirte a Primos\?/}).waitFor()
    assert.equal(await page.locator('input').count(), 0)
    await button(page, /Cancel|Cancelar/).click()
  }
  await row.click()
  await button(page, /Continue|Continuar/).press('Enter')
  const field = page.locator('input[type=password]')
  const submit = button(page, /Join team|Unirme al equipo/)
  if (retry) {
    await field.fill(pin)
    await checkPending(page, submit, '**/join', /Joining…|Uniéndote…/, /Incorrect PIN|PIN incorrecto/)
  }
  await field.fill(code)
  await submit.click()
  await page.getByRole('contentinfo').getByRole('button', {name: team}).waitFor()
}

async function leave(page, team) {
  await button(page, team).click()
  await button(page, /Leave team|Salir del equipo/).click()
}

async function reset(host, guest) {
  const team = button(guest, 'Primos')
  await team.press('Enter')
  const dialog = guest.getByRole('dialog')
  const show = button(dialog, /Show PIN|Mostrar PIN/)
  const check = async expected => {
    await dialog.getByText('••••').waitFor()
    await show.click()
    await button(dialog, /Hide PIN|Ocultar PIN/).waitFor()
    const digits = dialog.getByRole('status').filter({hasText: /^\d{4}$/})
    await digits.waitFor()
    assert.ok(await digits.innerText() === expected)
  }
  await check(pin)
  await visibility(guest, 'hidden')
  await dialog.getByText('••••').waitFor()
  await visibility(guest, 'visible')
  await check(pin)
  await button(dialog, /Close|Cerrar/).click()
  assert.ok(await focused(team))
  await button(host, /Reset team PIN · Primos|Restablecer PIN del equipo · Primos/).click()
  await host.getByLabel(/New 4-digit PIN|Nuevo PIN de 4/).fill(replacement)
  await button(host.getByRole('dialog'), /Save PIN|Guardar PIN/).click()
  await host.getByText(/PIN updated|PIN actualizado/).waitFor()
  await button(host.getByRole('dialog'), /Close|Cerrar/).click()
  await team.click()
  await check(replacement)
  await button(dialog, /Hide PIN|Ocultar PIN/).click()
  await dialog.getByText('••••').waitFor()
  await button(dialog, /Close|Cerrar/).click()
}

async function participation(host, competes) {
  const play = host.getByRole('radio', {name: /Host and play|Organizar y jugar/})
  const only = host.getByRole('radio', {name: /Host only|Solo organizar/})
  const review = button(host, /Review & start|Revisar e iniciar/)
  const position = () => review.evaluate(el => el.offsetTop)
  await host.evaluate(() => globalThis.document.fonts.ready)
  assert.ok(await play.isChecked())
  const before = await position()
  for (const [target, fail] of [[only, true], [only, false], [play, false]]) {
    const gate = Promise.withResolvers()
    await host.route('**/participation', async route => {
      await gate.promise
      if (fail) await route.abort()
      else await route.continue()
    }, {times: 1})
    try {
      await target.click()
      await host.getByText(/Saving choice|Guardando…/).filter({visible: true}).waitFor()
      assert.ok(await review.isDisabled())
      assert.equal(await position(), before)
    } finally {
      gate.resolve()
    }
    if (fail) await alert(host, /confirm your change|confirmar el cambio/)
    await host.getByText(/Ready to start|Todo listo para empezar/).waitFor()
    assert.ok(await (fail ? play : target).isChecked())
    assert.equal(await position(), before)
  }
  if (!competes) await only.click()
  await review.click()
}

const close = page => button(page, /^(Close|Cerrar)$/).click()

async function selectPhoto(page, index) {
  await tiles(page).nth(index).click()
  await link(page, /^(Upload|Subir)$/).click()
  const buffer = await sharp({create: {width: 320, height: 240, channels: 3, background: '#2791a3'}}).jpeg().toBuffer()
  await page.getByLabel(/Choose from library|Elegir de la galería/).setInputFiles({
    name: 'bingo.jpg', mimeType: 'image/jpeg', buffer,
  })
  await page.getByText(/bingo.jpg/).waitFor()
}

async function interruptTransfer(page, port) {
  await link(page, /Go back|Volver/).click()
  await link(page, /^(Upload|Subir)$/).click()
  await page.getByText(/bingo.jpg/).waitFor()
  await close(page)
  await page.getByRole('progressbar').waitFor()
  const tile = tiles(page).first()
  assert.ok(await focused(tile))
  await tile.press('Enter')
  await page.getByText(/bingo.jpg/).waitFor()

  const gate = Promise.withResolvers()
  const storage = url => url.port === port
  await page.route(storage, async route => {
    await gate.promise
    await route.abort('connectionreset')
  }, {times: 1})
  try {
    const transfer = page.waitForRequest(req => req.method() === 'PUT' && storage(new URL(req.url())))
    await button(page, /^(Upload|Subir)$/).click()
    await transfer
    await close(page)
    await button(page, 'Primos').click()
    await page.getByText(/finishes uploading|termine de subir/).waitFor()
    assert.ok(await button(page, /Leave team|Salir del equipo/).isDisabled())
    await close(page)
  } finally {
    gate.resolve()
  }
  await tile.getByText(/transfer was interrupted|interrumpió la transferencia/).waitFor()
  await tile.click()
}

async function submit(page, index, port) {
  await selectPhoto(page, index)
  if (port) await interruptTransfer(page, port)
  const accepted = page.waitForResponse('**/accept')
  await button(page, port ? /Retry upload|Reintentar subida/ : /^(Upload|Subir)$/).click()
  const response = await accepted
  assert.ok(response.ok())
  const receipt = await response.json()
  assert.equal(receipt.state, 'accepted')
  if (index === 4) {
    assert.equal(receipt.score, null)
    await page.getByRole('status').filter({hasText: /Photo added after game end|Foto agregada después/}).waitFor()
  } else {
    assert.equal(receipt.score.pointsEarned, index === 3 ? 2 : 0)
    if (index === 3) {
      await page.getByRole('dialog').getByText(/bonus point|punto extra/).waitFor()
      await button(page, /Keep playing|Seguir jugando/).click()
    }
  }
  await close(page)
  await page.getByRole('progressbar', {name: new RegExp('^' + (index + 1) + ' (of|de) 16')}).waitFor()
}

async function inspectPhoto(page, index, outsider) {
  await tiles(page).nth(index).click()
  const enlarge = button(page, /Enlarge photo|Ampliar foto/)
  await enlarge.waitFor({timeout: 30000})
  const preview = page.waitForResponse('**/large')
  await enlarge.click()
  const response = await preview
  assert.ok(response.ok())
  const image = page.getByRole('dialog').getByRole('img')
  await image.evaluate(img => img.decode())
  assert.ok(await image.evaluate(img => img.naturalWidth > 0))
  const denied = await outsider.request.get(response.url())
  assert.ok([401, 403, 404].includes(denied.status()))
  await button(page, /Close photo|Cerrar foto/).click()
  await close(page)
}

for (const [locale, competes] of [['en-US', true], ['es-GT', false]]) {
  test(locale + (competes ? ' · Host and play' : ' · Host only'), async t => {
    const browser = await chromium.launch({channel: 'chrome'})
    t.after(() => browser.close())
    console.log('Chrome ' + browser.version() + ', 320×480 touch and 125% text, 1024×768 desktop')
    const project = disposableProject()
    t.after(project.cleanup)
    project.run('local:setup', 'pipe')
    project.run('local:seed', 'pipe')
    const url = await startPhoneGateway(t, project) + '/'
    const secret = project.settings('services.env').HOST_PIN

    async function visit(mobile = true, historical = false) {
      const context = await browser.newContext({
        locale, ignoreHTTPSErrors: true, hasTouch: mobile,
        viewport: mobile ? {width: 320, height: 480} : {width: 1024, height: 768},
      })
      context.setDefaultTimeout(12000)
      if (mobile) await context.addInitScript(() => {
        globalThis.addEventListener('DOMContentLoaded', () => {
          globalThis.document.documentElement.style.fontSize = '125%'
        })
      })
      if (historical) {
        const joined = await context.request.post(url + 'api/games/' + fixtureId(1) + '/teams/' + fixtureId(3) + '/join',
          {data: {pin: project.settings('team-pins.env').PARTY_GUESTS_PIN}})
        assert.equal(joined.status(), 200)
      }
      const page = await context.newPage()
      await page.goto(url)
      await page.getByRole('heading', {name: locale === 'en-US' ? 'Choose your team' : 'Elige tu equipo'}).waitFor()
      assert.equal(await page.getByRole('alert').count(), 0)
      return page
    }

    const host = await visit()
    const other = await visit(false)
    const guest = await visit(true, true)
    await checkPolling(guest)
    const claimButton = button(other, /Sign in as host|Iniciar sesión como anfitrión/)
    await claimButton.click()
    const arrival = guest.waitForResponse(response => lobby(response) && response.status() === 200)
    await claim(host, secret, true)
    await arrival
    await alert(other, /already created|ya creó/)
    await button(other, /Cancel|Cancelar/).click()
    assert.equal(await claimButton.count(), 0)
    await leave(host, 'Fiesta')
    await host.getByText(/available again|volverá a estar disponible/).waitFor()
    const remove = page => button(page, /Leave and delete team|Salir y eliminar el equipo/)
    await checkPending(host, remove(host), '**/session/leave', /Leaving…|Saliendo…/)
    await claimButton.waitFor()
    await claim(host, secret)
    await join(other, 'Fiesta', secret)
    await button(other, /Share game|Compartir juego/).waitFor()
    const signOut = button(host, /Sign out of host controls|Cerrar sesión de anfitrión/)
    await checkPending(host, signOut, '**/host/session', /Signing out…|Cerrando sesión…/, 'offline')
    await signOut.click()
    await host.getByText(/Get ready to host!|¡Prepara el juego!/).waitFor()
    const controls = page => link(page, /Host controls|Anfitrión/)
    await controls(host).click()
    await host.getByLabel(/4-digit host PIN|PIN de anfitrión de 4/).fill(secret)
    await button(host, /^(Sign in|Iniciar sesión)$/).click()
    await button(host, /Share game|Compartir juego/).waitFor()
    await other.reload()
    await button(other, /Share game|Compartir juego/).waitFor()
    await expire(other, project, true)
    const reentry = other.getByLabel(/4-digit host PIN|PIN de anfitrión de 4/)
    await reentry.waitFor()
    assert.equal(await button(other, /Share game|Compartir juego/).count(), 0)
    await reentry.fill(secret)
    await button(other, /^(Sign in|Iniciar sesión)$/).click()
    await button(other, /Share game|Compartir juego/).waitFor()
    await create(guest, 'Primos', true)
    await guest.getByText(/Waiting for the host|Esperando al anfitrión/).waitFor()
    assert.equal(await controls(guest).count(), 0)
    await reset(host, guest)
    const mate = await visit()
    const shared = await mate.context().newPage()
    await shared.goto(url)
    await button(shared, 'Primos').click()
    await join(mate, 'Primos', replacement, true)
    await shared.getByRole('contentinfo').getByRole('button', {name: 'Primos'}).waitFor()
    await shared.close()
    const tab = await guest.context().newPage()
    await tab.goto(url)
    await button(tab, 'Primos').waitFor()
    const depart = page => button(page, /Leave on this device|Salir en este dispositivo/)
    await leave(guest, 'Primos')
    await depart(guest).waitFor()
    await leave(mate, 'Primos')
    await depart(mate).click()
    await button(mate.getByRole('main'), 'Primos').waitFor()
    await depart(guest).click()
    await alert(guest, /Review your choice|Revisa tu decisión/)
    await remove(guest).click()
    await button(tab, /Create a team|Crear un equipo/).waitFor()
    await tab.close()
    await create(guest, 'Temporal')
    await button(mate, 'Temporal').click()
    await button(host, /Remove team · Temporal|Eliminar equipo · Temporal/).click()
    const confirmRemoval = button(host.getByRole('dialog'), /Remove team|Eliminar equipo/)
    await checkPending(host, confirmRemoval, '**/host/teams/*', /Removing…|Eliminando…/, 'offline')
    await confirmRemoval.click()
    await alert(mate, /no longer available|ya no está disponible/)
    await guest.reload()
    await alert(guest, /session has ended|sesión terminó/)
    await button(mate, /Cancel|Cancelar/).click()
    console.log('Lobby, host access, PIN reset, concurrent departures and stale forms checked')
    await participation(host, competes)
    if (competes) await create(guest, 'Primos')
    await button(host, /Start game|Iniciar juego/).click()
    await button(host, /End game|Terminar juego/).waitFor()
    const standings = page => link(page, /Leaderboard|Posiciones/)
    if (!competes) {
      await standings(host).click()
      await host.getByText(/first competing team|Aún no hay equipos en competencia/).waitFor()
      await link(host, /Status|Estado/).click()
      await host.getByText(/hosting without competing|sin competir/).waitFor()
      await controls(host).click()
      await create(guest, 'Primos')
    }
    await guest.getByRole('progressbar').waitFor()
    assert.equal(await tiles(guest).count(), 16)
    await join(mate, 'Primos', pin)
    await mate.getByRole('progressbar').waitFor()
    assert.deepEqual(await tiles(mate).allTextContents(), await tiles(guest).allTextContents())
    console.log('Participation, Start and shared board checked')
    const outsider = await visit()
    for (let index = 0; index < 4; index++) {
      await submit(guest, index, index === 0 ? project.env.BINGO_PHONE_STORAGE_PORT : undefined)
    }
    await guest.getByText(/2 points|2 puntos/).waitFor()
    await mate.reload()
    await mate.getByText(/2 points|2 puntos/).waitFor()
    await inspectPhoto(mate, 0, outsider)
    await standings(mate).click()
    const scores = mate.getByRole('table')
    await scores.waitFor()
    assert.equal(await scores.getByText('Fiesta').count(), competes ? 1 : 0)
    const totals = scores.getByRole('row').filter({hasText: 'Primos'}).getByRole('cell')
    assert.deepEqual((await totals.allTextContents()).slice(-3), ['1', '1', '2'])
    await leave(mate, 'Primos')
    await depart(mate).click()
    await button(mate.getByRole('main'), 'Primos').waitFor()
    await selectPhoto(guest, 5)
    await leave(guest, 'Primos')
    await depart(guest).click()
    await button(guest.getByRole('main'), 'Primos').waitFor()
    assert.equal(await guest.getByText(/bingo.jpg/).count(), 0)
    assert.equal(await guest.getByRole('progressbar').count(), 0)
    await create(guest, 'Amigos')
    await guest.getByRole('progressbar', {name: /^0 (of|de) 16/}).waitFor()
    await tiles(guest).nth(5).click()
    await link(guest, /^(Upload|Subir)$/).click()
    await guest.getByText(/No image selected|Ninguna imagen seleccionada/).waitFor()
    console.log('Upload recovery, previews, scoring and draft isolation checked')
    await button(outsider, /Create a team|Crear un equipo/).click()
    await button(host, /End game|Terminar juego/).click()
    await button(host, /End scoring|Cerrar puntuación/).click()
    await button(host, /^(Refresh|Actualizar)$/).waitFor()
    await alert(outsider, /creation is closed|no se pueden crear/)
    await button(outsider, /Cancel|Cancelar/).click()
    assert.equal(await button(outsider, /Create a team|Crear un equipo/).count(), 0)
    await join(mate, 'Primos', pin)
    await mate.getByText(/no more points|sin sumar puntos/).waitFor()
    await inspectPhoto(mate, 0, guest)
    await submit(mate, 4)
    await inspectPhoto(mate, 4, guest)
    await standings(mate).click()
    await scores.waitFor()
    assert.deepEqual((await totals.allTextContents()).slice(-3), ['1', '1', '2'])
    await button(host, /^(Refresh|Actualizar)$/).click()
    await button(host, /Game log|Registro del juego/).click()
    const entries = host.getByRole('list', {name: /Game log|Registro del juego/})
    await entries.getByText(/Game started|Inicio del juego/).waitFor()
    await entries.getByText(/Scoring ended|Fin de la puntuación/).waitFor()
    await host.getByRole('combobox', {name: /^(Team|Equipo)$/}).selectOption({label: 'Primos'})
    const filter = host.getByRole('combobox', {name: /Event type|Tipo de evento/})
    await filter.selectOption(competes ? 'opening' : 'walk_in')
    await entries.getByRole('button').click()
    await entries.getByText(/Milestone bonuses|Bonos por hito/).waitFor()
    await filter.selectOption('submission')
    assert.equal(await entries.getByRole('button').count(), 4)
    await entries.getByRole('button', {name: /2 points|2 puntos/}).click()
    await entries.getByText(/Milestone bonuses · 1|Bonos por hito · 1/).waitFor()
    await filter.selectOption('late')
    await entries.getByRole('button', {name: /Late photo|Foto tardía/}).click()
    await entries.getByRole('img').evaluate(image => image.decode())
    const sibling = await mate.context().newPage()
    await sibling.goto(url)
    await selectPhoto(sibling, 6)
    await mate.route('**/session/leave', async route => {
      const response = await route.fetch()
      assert.ok(response.ok())
      await route.abort('connectionreset')
    }, {times: 1})
    await leave(mate, 'Primos')
    await depart(mate).click()
    for (const page of [mate, sibling]) {
      await button(page.getByRole('main'), 'Primos').waitFor()
      assert.equal(await page.getByRole('alert').count(), 0)
      assert.equal(await page.getByText(/bingo.jpg/).count(), 0)
      assert.equal(new URL(page.url()).hash, '')
    }
    await join(mate, 'Primos', pin)
    await selectPhoto(sibling, 6)
    const cdp = await sibling.context().newCDPSession(sibling)
    await cdp.send('Page.setWebLifecycleState', {state: 'frozen'})
    try {
      await leave(mate, 'Primos')
      await depart(mate).click()
      await join(mate, 'Amigos', pin)
    } finally {
      await cdp.send('Page.setWebLifecycleState', {state: 'active'})
    }
    await sibling.getByRole('contentinfo').getByRole('button', {name: 'Amigos'}).waitFor()
    await sibling.getByRole('progressbar', {name: /^0 (of|de) 16/}).waitFor()
    assert.equal(await sibling.getByText(/bingo.jpg/).count(), 0)
    assert.equal(new URL(sibling.url()).hash, '')
    await sibling.close()
    console.log('Post-End lost leave reply and frozen tab team switch checked')
    await expire(mate, project)
    await alert(mate, /session has ended|sesión terminó/)
    const hostTab = await host.context().newPage()
    await hostTab.goto(host.url())
    const share = page => button(page, /Share game|Compartir juego/)
    await share(hostTab).waitFor()
    await button(host, /Sign out of host controls|Cerrar sesión de anfitrión/).click()
    await share(hostTab).waitFor({state: 'hidden'})
    await button(hostTab, 'Fiesta').waitFor()
    assert.equal(await button(hostTab, /Game log|Registro del juego/).count(), 0)
    await other.reload()
    await share(other).waitFor()
    assert.equal(await scores.count(), 0)
    console.log('End, late submission, final standings and game log checked')
  })
}
