import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { configure, launch, setNetworks, trialBrowser, trialDirectory } from './fixture.mjs'

const home = {adapter: 'Wi-Fi', guid: 'wifi', address: '127.0.0.1', profile: 'A', interfaceType: 71,
  connected: true, physical: true, metric: 8}
const venue = {...home, adapter: 'Ethernet', guid: 'wire', interfaceType: 6, address: '127.0.0.2', profile: 'B'}

async function released(host, port) {
  const probe = createServer().listen(port, host)
  await once(probe, 'listening')
  await new Promise(resolve => probe.close(resolve))
}

test('Stop cancels a move while checking its certificate and releases both networks and the dashboard', async t => {
  const directory = await trialDirectory(t)
  const {ca, port} = await configure(directory)
  const {origin, exited} = await launch(t, directory, {
    env: {NODE_OPTIONS: '--import=' + new URL('slow-certificate.mjs', import.meta.url).href},
  })
  const host = await (await trialBrowser(t, ca)).newPage({locale: 'es', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  await setNetworks(directory, [home, venue])
  await host.getByRole('button', {name: 'Cambiar red'}).click()
  await host.getByRole('radio', {name: /Ethernet/}).check()
  await host.getByRole('button', {name: 'Confirmar red'}).click()
  await host.getByText('Comprobando red…').waitFor()
  // Wait for the old network to retire before pressing Stop.
  const timeout = AbortSignal.timeout(5000)
  while ((await (await fetch(origin + '/api/status', {signal: timeout})).json()).listener === 'ready') {
    await delay(25)
  }
  await host.getByRole('button', {name: 'Detener prueba'}).click()
  await host.getByText('Prueba detenida').waitFor()
  assert.equal((await exited)[0], 0)
  await released(home.address, Number(new URL(origin).port))
  await released(home.address, port)
  await released(venue.address, port)
})

test('Stop after a failed move cancels DNS retries even when the destination becomes available', async t => {
  const directory = await trialDirectory(t)
  const {ca, port} = await configure(directory)
  const {origin, exited} = await launch(t, directory)
  const host = await (await trialBrowser(t, ca)).newPage({locale: 'en'})
  host.setDefaultTimeout(5000)
  await host.goto(origin)
  const blocker = createServer().listen(port, venue.address)
  t.after(() => blocker.close())
  await once(blocker, 'listening')
  await setNetworks(directory, [home, venue])
  await host.getByRole('button', {name: 'Change network'}).click()
  await host.getByRole('radio', {name: /Ethernet/}).check()
  await host.getByRole('button', {name: 'Confirm network'}).click()
  await host.getByText(/Free the port/).waitFor()
  await host.getByText('Network update pending').waitFor()
  await host.getByRole('button', {name: 'Stop trial'}).click()
  await host.getByText('Trial stopped').waitFor()
  await new Promise(resolve => blocker.close(resolve))
  assert.equal((await exited)[0], 0)
  await released(home.address, Number(new URL(origin).port))
  await released(home.address, port)
  await released(venue.address, port)
})
