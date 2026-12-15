import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { get } from 'node:https'
import { get as httpGet } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { configure, launch, setNetworks, trialDirectory } from './fixture.mjs'

test('host can diagnose missing settings in both languages and stop from a narrow dashboard', async t => {
  const {origin, exited} = await launch(t, await trialDirectory(t))
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage({locale: 'en', viewport: {width: 320, height: 620}})
  await page.goto(origin)
  await page.getByText('Missing settings.env').waitFor()
  await page.getByText('Unverified').waitFor()
  await page.getByRole('button', {name: 'Español'}).click()
  await page.getByText('Falta settings.env').waitFor()
  assert.ok(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth))
  await page.getByRole('button', {name: 'Detener prueba'}).click()
  await page.getByText('Prueba detenida').waitFor()
  assert.equal((await exited)[0], 0)
  await assert.rejects(fetch(origin))
})

function guest({url, ca}, path) {
  return new Promise((resolve, reject) => {
    get(url + path, {ca, family: 4}, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
}

test('guest HTTPS stays off until the host confirms the proposed address', async t => {
  const directory = await trialDirectory(t)
  const settings = await configure(directory)
  const {origin} = await launch(t, directory, {confirm: false})
  const id = (await (await fetch(origin + '/api/status')).json()).networks[0].id
  const confirm = (from, body) => fetch(origin + '/api/network/confirm', {
    method: 'POST', headers: {origin: from, 'content-type': 'application/json'}, body: JSON.stringify(body),
  })
  assert.equal((await confirm(settings.url, {id})).status, 403)
  assert.equal((await confirm(origin, {id, address: '0.0.0.0'})).status, 400)
  assert.equal((await confirm(origin, {id: 'unknown'})).status, 409)
  assert.equal((await fetch(origin + '/api/status', {headers: {origin: settings.url}})).status, 403)
  const rebound = await new Promise((resolve, reject) => {
    httpGet(origin + '/api/status', {headers: {host: 'untrusted.invalid'}}, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
  assert.equal(rebound, 403)
  await assert.rejects(guest(settings, '/'))
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage({locale: 'en'})
  page.setDefaultTimeout(5000)
  await page.goto(origin)
  const choice = page.getByRole('radio', {name: /Wi-Fi.*127\.0\.0\.1/})
  assert.ok(await choice.isChecked())
  await page.getByRole('button', {name: 'Confirm network'}).click()
  await page.getByLabel('Run code').waitFor()
  assert.ok(await page.getByLabel('Run code').evaluate(code => code.matches(':focus')))
  assert.equal(await page.getByRole('combobox').inputValue(), 'test-only')
  assert.equal(await guest(settings, '/'), 200)
  const guestConfirm = await new Promise((resolve, reject) => {
    get(settings.url + '/api/network/confirm', {
      ca: settings.ca, family: 4, method: 'POST', headers: {origin: settings.url},
    }, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
  assert.equal(guestConfirm, 404)
})

test('a network changed during confirmation must be reviewed again, even on the same adapter and address', async t => {
  const directory = await trialDirectory(t)
  const settings = await configure(directory)
  const wifi = {adapter: 'Wi-Fi', address: '127.0.0.1', profile: 'A', guid: 'wifi', physical: true,
    connected: true, interfaceType: 71, metric: 8}
  await setNetworks(directory, [wifi, {...wifi, adapter: 'Wired', guid: 'wire', interfaceType: 6, address: '127.0.0.2'}])
  const {origin} = await launch(t, directory, {confirm: false})
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  await host.addStyleTag({content: 'html { font-size: 125% }'})
  const confirm = host.getByRole('button', {name: 'Confirm network'})
  await confirm.waitFor()
  assert.equal(await host.getByRole('radio', {checked: true}).count(), 0)
  assert.ok(await confirm.isDisabled())
  await host.getByRole('radio', {name: /Wi-Fi/}).check()
  const hold = Promise.withResolvers()
  await host.route('**/api/network/confirm', async route => {
    await hold.promise
    await route.continue()
  }, {times: 1})
  const top = () => confirm.evaluate(button => button.offsetTop)
  const before = await top()
  await confirm.click()
  await host.getByText('Checking network…').waitFor()
  assert.equal(await top(), before)
  assert.ok(await confirm.evaluate(button => button.matches(':focus')))
  await assert.rejects(guest(settings, '/'))
  await setNetworks(directory, [{...wifi, profile: 'B'}])
  hold.resolve()
  await host.getByText(/Network changed/).waitFor()
  assert.ok(await confirm.evaluate(button => button.matches(':focus')))
  await assert.rejects(guest(settings, '/'))
  await host.getByRole('button', {name: 'Español'}).click()
  await host.getByText(/Cambió la red/).waitFor()
  await setNetworks(directory, [])
  await host.getByRole('button', {name: 'Confirmar red'}).click()
  await host.getByText(/Conéctate al wifi/).waitFor()
  await assert.rejects(guest(settings, '/'))
  await setNetworks(directory, [wifi])
  await host.getByRole('button', {name: 'Buscar redes'}).click()
  await host.getByRole('radio', {name: /Wi-Fi/}).waitFor()
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  await host.getByRole('button', {name: 'Confirmar red'}).click()
  await host.getByLabel('Código de prueba').waitFor()
  assert.equal(await guest(settings, '/'), 200)
})

test('the HTTPS guest and host remain separate and release both ports on stop', async t => {
  const directory = await trialDirectory(t)
  const settings = await configure(directory)
  const {origin, exited} = await launch(t, directory)
  const status = async () => (await fetch(origin + '/api/status')).json()
  assert.equal((await status()).listener, 'ready')
  assert.equal((await status()).dns, 'match')
  assert.equal((await status()).guestUrl, settings.url)
  assert.equal(await guest(settings, '/'), 200)
  assert.equal((await fetch(origin + '/api/recheck', {method: 'POST'})).status, 403)
  for (const path of ['/api/status', '/api/stop', '/key.pem', '/settings.env']) {
    assert.equal(await guest(settings, path), 404)
  }
  const stop = from => fetch(origin + '/api/stop', {method: 'POST', headers: {origin: from}})
  assert.equal((await stop(settings.url)).status, 403)
  assert.equal((await stop(origin)).status, 204)
  assert.equal((await exited)[0], 0)
  await assert.rejects(fetch(origin))
  await assert.rejects(guest(settings, '/'))
  const restarted = await launch(t, directory)
  assert.equal(await guest(settings, '/'), 200)
  assert.equal((await fetch(restarted.origin + '/api/status')).status, 200)
})

test('malformed settings leave the dashboard accessible without starting guest HTTPS', async t => {
  const directory = await trialDirectory(t)
  await writeFile(resolve(directory, 'settings.env'), 'ADDRESS=127.0.0.1\nHOSTNAME=localhost\nPORT=65536')
  const {origin} = await launch(t, directory)
  const status = await (await fetch(origin + '/api/status')).json()
  assert.equal(status.settings, 'invalid')
  assert.ok(!status.guestUrl)
})

test('a wrong-host certificate is reported independently of DNS and never served', async t => {
  const directory = await trialDirectory(t)
  const settings = await configure(directory)
  const key = await readFile(resolve(directory, 'key.pem'))
  await configure(directory, 'example.invalid')
  await writeFile(resolve(directory, 'settings.env'), 'HOSTNAME=localhost\nPORT=' + settings.port)
  const {origin} = await launch(t, directory)
  const status = await (await fetch(origin + '/api/status')).json()
  assert.equal(status.certificate, 'invalid')
  assert.equal(status.dns, 'match')
  assert.equal(status.networkReady, false)
  assert.equal(status.listener, 'off')
  await assert.rejects(guest(settings, '/'))
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage({locale: 'es'})
  page.setDefaultTimeout(5000)
  await page.goto(origin)
  await page.getByText(/Restaura el certificado/).waitFor()
  await writeFile(resolve(directory, 'chain.pem'), settings.ca)
  await writeFile(resolve(directory, 'key.pem'), key)
  await page.getByRole('button', {name: 'Confirmar red'}).click()
  await page.getByLabel('Código de prueba').waitFor()
  assert.equal(await guest(settings, '/'), 200)
})

test('an occupied port leaves bilingual connection diagnostics, retry and stop available', async t => {
  const directory = await trialDirectory(t)
  const settings = await configure(directory)
  const {port} = settings
  const blocker = createServer()
  blocker.listen(port, '127.0.0.1')
  await once(blocker, 'listening')
  t.after(() => blocker.close())
  const {origin} = await launch(t, directory)
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage({locale: 'es', viewport: {width: 320, height: 600}})
  page.setDefaultTimeout(4500)
  await page.goto(origin)
  await page.getByText(/Libera el puerto/).waitFor()
  await page.getByText('No se pudo abrir el puerto').waitFor({timeout: 3000})
  await page.getByText('127.0.0.1', {exact: true}).waitFor()
  await page.getByText(String(port), {exact: true}).waitFor()
  await page.getByText('Nombre y fechas válidos').waitFor()
  await page.getByRole('button', {name: 'English'}).click()
  await page.getByText('Could not bind port').waitFor()
  await page.getByText('Network update pending').waitFor()
  await page.getByText('Matches the selected address').waitFor()
  await page.getByText(/Free the port/).waitFor()
  await new Promise(resolve => blocker.close(resolve))
  await page.getByRole('button', {name: 'Confirm network'}).click()
  await page.getByLabel('Run code').waitFor()
  assert.equal(await guest(settings, '/'), 200)
  await page.getByRole('button', {name: 'Stop trial'}).click()
  await page.getByText('Trial stopped').waitFor()
})
