import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { get } from 'node:https'
import { writeFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { configure, launch, trialDirectory } from './fixture.mjs'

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
  const {port} = await configure(directory, 'example.invalid')
  const address = Object.values(networkInterfaces()).flat().find(entry =>
    entry.family === 'IPv4' && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(entry.address)
  )?.address ?? '127.0.0.1'
  await writeFile(resolve(directory, 'settings.env'), 'ADDRESS=' + address + '\nHOSTNAME=localhost\nPORT=' + port)
  const {origin} = await launch(t, directory)
  const status = await (await fetch(origin + '/api/status')).json()
  assert.equal(status.certificate, 'invalid')
  assert.equal(status.networkReady, false)
  assert.equal(status.dns, address === '127.0.0.1' ? 'match' : 'mismatch')
  assert.equal(status.listener, 'off')
})

test('an occupied port leaves bilingual connection diagnostics and stop available', async t => {
  const directory = await trialDirectory(t)
  const {port} = await configure(directory)
  const blocker = createServer()
  blocker.listen(port, '127.0.0.1')
  await once(blocker, 'listening')
  t.after(() => blocker.close())
  const {origin} = await launch(t, directory)
  const browser = await chromium.launch({channel: 'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage({locale: 'es', viewport: {width: 320, height: 600}})
  await page.goto(origin)
  await page.getByText('No se pudo abrir el puerto').waitFor({timeout: 3000})
  await page.getByText('127.0.0.1', {exact: true}).waitFor()
  await page.getByText(String(port), {exact: true}).waitFor()
  await page.getByText('Nombre y fechas válidos').waitFor()
  await page.getByRole('button', {name: 'English'}).click()
  await page.getByText('Could not bind port').waitFor()
  await page.getByText('Network update pending').waitFor()
  await page.getByText('Matches the selected address').waitFor()
  await page.getByRole('button', {name: 'Stop trial'}).click()
  await page.getByText('Trial stopped').waitFor()
})
