import assert from 'node:assert/strict'
import { test } from 'node:test'
import { configure, dnsPublisher, launch, trialBrowser, trialDirectory } from './fixture.mjs'

async function dashboard(t, answers, fastClock = false) {
  const directory = await trialDirectory(t)
  const publish = dnsPublisher(directory)
  await publish(answers)
  const {ca} = await configure(directory, 'trial.example.test')
  const {origin} = await launch(t, directory, {
    env: {NODE_OPTIONS: '--import=' + new URL('isolated-dns.mjs', import.meta.url).href,
      FAST_TRIAL_CLOCK: fastClock ? '1' : ''},
  })
  const page = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  page.setDefaultTimeout(5000)
  await page.goto(origin)
  await page.addStyleTag({content: 'html {font-size: 125%}'})
  return {page, publish, origin}
}

test('automatic checks pause on a missing authoritative answer and the host can resume them', async t => {
  const {page, publish} = await dashboard(t, {b: 'ENODATA'}, true)
  await page.getByText(/b.example.test.*No A record found/).waitFor()
  await page.getByText('Automatic checks paused. Recheck to try again.').waitFor({timeout: 8000})
  assert.equal(await page.getByText('Network ready').count(), 0)
  await page.getByText(/wait.*cached.*expire/i).waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText(/Espera.*caché/).waitFor()
  await publish({host: ['192.168.0.28']})
  await page.getByRole('button', {name: 'Volver a comprobar'}).click()
  await page.getByText(/Dirección desactualizada.*192.168.0.28/).waitFor()
  await publish({})
  await page.getByText('Red lista', {exact: true}).waitFor()
  await page.getByText('Sin verificar', {exact: true}).waitFor()
})

test('a manual recheck supersedes an in-flight automatic sample', async t => {
  const {page, publish, origin} = await dashboard(t, {host: 'ENOTFOUND'})
  const status = async () => (await fetch(origin + '/api/status')).json()
  await page.getByText('No A record found').waitFor()
  await publish({delay: 3500})
  const automatic = await page.waitForResponse(async response => response.url().endsWith('/api/status')
    && (await response.json()).moves[0].checks.at(-1).trigger === 'automatic', {timeout: 9000})
  await publish({})
  await page.getByRole('button', {name: 'Recheck'}).click()
  await page.getByText('Network ready').waitFor()
  const checks = (await status()).moves[0].checks
  assert.equal(checks[1].superseded, true)
  assert.equal(checks[2].trigger, 'manual')
  assert.equal((await automatic.json()).checkingDns, true)
})

test('a stale authoritative address keeps the party link pending despite a matching host lookup', async t => {
  const {page, publish} = await dashboard(t, {b: ['192.168.0.80']})
  await page.getByText('Network update pending').waitFor()
  await page.getByText('Host resolver').waitFor()
  await page.getByText('Authoritative DNS').waitFor()
  await page.getByText(/Stale.*192\.168\.0\.80/).waitFor()
  await page.getByText(/Matches.*127\.0\.0\.1/).first().waitFor()
  await page.getByText(/Edit.*existing A record.*trial\.example\.test.*127\.0\.0\.1.*DNS only.*60 seconds/).waitFor()
  assert.equal(await page.getByText('Network ready').count(), 0)
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText('Actualización de red pendiente').waitFor()
  await page.getByText(/Edita.*registro A existente.*trial\.example\.test.*127\.0\.0\.1.*Solo DNS.*60 segundos/).waitFor()
  await publish({b: 'ETIMEOUT'})
  await page.getByRole('button', {name: 'Volver a comprobar'}).click()
  await page.getByText(/b.example.test.*Consulta no disponible/).waitFor()
  await page.getByText('Actualización de red pendiente').waitFor()
  await publish({})
  await page.getByRole('button', {name: 'Volver a comprobar'}).click()
  await page.getByText('Red lista', {exact: true}).waitFor()
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('a host can supersede a slow lookup and recheck in either language without losing focus', async t => {
  const {page, origin, publish} = await dashboard(t, {host: 'ENOTFOUND', a: 'ETIMEOUT'})
  await page.getByText('No A record found').waitFor()
  await page.getByText(/a.example.test.*Check unavailable/).waitFor()
  assert.equal((await fetch(origin + '/api/recheck', {method: 'POST', headers: {origin: 'https://example.test'}})).status, 403)
  assert.equal((await fetch(origin + '/api/recheck', {method: 'POST', headers: {origin}, body: 'extra'})).status, 400)
  for (const spanish of [false, true]) {
    if (spanish) await page.getByRole('button', {name: 'Español'}).click()
    const button = page.getByRole('button', {name: spanish ? 'Volver a comprobar' : 'Recheck'})
    const top = () => button.evaluate(el => el.getBoundingClientRect().top + globalThis.scrollY)
    const start = await top()
    await publish({host: ['192.168.0.62'], delay: 3400})
    await button.click()
    await page.getByText(spanish ? 'Comprobando DNS…' : 'Checking DNS…').waitFor()
    assert.equal(await top(), start)
    await publish({host: 'EAI_AGAIN'})
    await button.click()
    await page.getByText(spanish ? 'Consulta no disponible' : 'Check unavailable', {exact: true}).waitFor()
    await publish({a: 'ETIMEOUT'})
    await button.click()
    await page.getByText(spanish ? 'Red lista' : 'Network ready', {exact: true}).waitFor()
    await page.getByText(spanish ? 'Sin verificar' : 'Unverified', {exact: true}).waitFor()
    for (let i = 0; i < 3; i++) await page.waitForResponse('**/api/status')
    assert.equal(await top(), start)
    assert.ok(await button.evaluate(el => el === globalThis.document.activeElement))
    assert.equal(await page.getByText('192.168.0.62').count(), 0)
    assert.ok((await (await fetch(origin + '/api/status')).json()).networkReady)
    assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  }
})
