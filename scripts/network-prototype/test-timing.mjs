import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFile, readFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { configure, dnsPublisher, home, launch, moveToNetwork, setPageHidden, trialBrowser, trialDirectory, trialRequests, venue } from './fixture.mjs'
import { checkPrivate, env, provider, record, setup, windows } from './provider-fixture.mjs'

async function dashboard(t) {
  const directory = await trialDirectory(t)
  const publish = dnsPublisher(directory)
  await publish({})
  await writeFile(join(directory, 'peer.txt'), '192.168.0.4')
  const {ca, url, port} = await configure(directory, record.name)
  const change = (source, patch) => provider(directory, {records: [{...record, content: source.address}], patch})
  await change(home)
  setup(directory)
  const {origin} = await launch(t, directory, {
    env: {NODE_OPTIONS: env.NODE_OPTIONS + ' --import=' + new URL('isolated-peer.mjs', import.meta.url).href},
  })
  // Change where Chrome's test hostname goes without changing the invitation,
  // terminating TLS or touching machine DNS.
  let target = home.address
  const router = createServer(socket => {
    const upstream = connect(port, target)
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
    socket.pipe(upstream).pipe(socket)
  })
  router.listen(port, '127.0.0.3')
  await once(router, 'listening')
  t.after(() => router.close())
  const browser = await trialBrowser(t, ca, '127.0.0.3')
  const host = await browser.newPage({locale: 'en', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(9000)
  await host.goto(origin)
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  await host.getByText(/Record readable/).waitFor()
  const guest = await browser.newPage({locale: 'en'})
  guest.setDefaultTimeout(9000)
  await guest.goto(url)
  await guest.getByText('No photos yet.').waitFor()
  const click = name => host.getByRole('button', {name, exact: true}).click()
  async function move(network) {
    await moveToNetwork(directory, host, network)
    target = network.address
  }
  async function save(name = 'Save results') {
    const [file] = await Promise.all([host.waitForEvent('download'), click(name)])
    const json = await readFile(await file.path(), 'utf8')
    checkPrivate(json)
    for (const secret of ['127.0.', '192.168.', 'example.test', 'Wi-Fi', 'wifi', 'PRIVATE KEY', 'https://', 'nonce', 'runId', 'scope', 'Private venue']) {
      assert.ok(!json.includes(secret))
    }
    return JSON.parse(json)
  }
  const status = async () => (await fetch(origin + '/api/status')).json()
  return {host, guest, click, move, save, status, change, publish, send: trialRequests(url, ca)}
}

test('dispatch samples DNS and accepts only the armed phone while the provider reply is pending', windows, async t => {
  const {host, guest, click, move, save, status, change, publish, send} = await dashboard(t)
  await guest.getByRole('button', {name: 'Begin connection test'}).click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await change(home, {wait: 3800})
  await move(venue)
  const next = [venue.address]
  await publish({host: next, a: next, b: next, delay: 1400})
  const release = Promise.withResolvers()
  const held = Promise.withResolvers()
  await guest.route('**/api/probe/challenge', async route => {
    held.resolve()
    await release.promise
    await route.continue()
  })
  await held.promise
  await click('Update DNS and measure')
  await host.getByText(/Verifying DNS update/).waitFor()
  const deadline = Date.now() + 5000
  while (!(await status()).moves[1].updates.length) {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  const other = await send('/api/connect', undefined, undefined, 'POST', venue.address)
  assert.equal(other.status, 200)
  assert.equal((await status()).probe.acknowledgedMs, null)
  const firstReply = guest.waitForResponse('**/api/probe/acknowledge')
  release.resolve()
  assert.equal((await (await firstReply).json()).destination, false)
  assert.equal((await status()).probe.acknowledgedMs, null)
  await guest.getByText('Destination verified.').waitFor()
  const [attempt] = (await status()).moves[1].updates
  assert.equal(attempt.outcome, 'pending')
  assert.ok(attempt.probe.acknowledgedMs > 0)
  await host.getByText(/DNS update verified/).waitFor()
  const [update] = (await status()).moves[1].updates
  assert.ok(update.authoritativeMs >= 0 && update.hostMs - update.authoritativeMs >= 1300)
  assert.ok(update.responseMs >= 3700 && update.responseMs > update.probe.acknowledgedMs)
  await host.getByText('Excellent', {exact: true}).waitFor()
  const result = (await save()).moves[1]
  assert.equal(result.retryIntervalMs, 5000)
  assert.deepEqual(result.checks.map(check => check.trigger), ['startup', 'dispatch'])
  assert.equal(result.trust, 'test-only')
  assert.equal(result.updates[0].rating, 'excellent')
  assert.equal(result.updates[0].probe.acknowledgedMs, update.probe.acknowledgedMs)
  assert.equal(await host.getByText('Mark DNS saved').count(), 0)
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('a denied write leaves the phone armed for an explicit retry on the same listener', windows, async t => {
  const {host, guest, click, move, save, status, change} = await dashboard(t)
  await guest.getByRole('button', {name: 'Begin connection test'}).click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await change(home, {deny: true})
  await move(venue)
  await click('Update DNS and measure')
  await host.getByText(/Edit denied/).waitFor()
  const denied = (await status()).moves[1].updates[0]
  assert.equal(denied.outcome, 'unchanged')
  await guest.waitForResponse('**/api/probe/acknowledge')
  const response = await guest.waitForResponse('**/api/probe/acknowledge')
  assert.equal((await response.json()).destination, false)
  await change(home)
  await click('Check access')
  await host.getByText(/Record readable/).waitFor()
  await click('Update DNS and measure')
  await guest.getByText('Destination verified.').waitFor()
  await host.getByText('Excellent', {exact: true}).waitFor()
  const [first, retry] = (await save()).moves[1].updates
  assert.deepEqual(first.probe, denied.probe)
  assert.equal(first.probe.acknowledgedMs, null)
  assert.equal(retry.rating, 'excellent')
  assert.ok(retry.probe.acknowledgedMs > 0)
})

test('only timed suspension invalidates a move and a repeat preserves both sets of samples', windows, async t => {
  const {host, guest, click, move, save, change} = await dashboard(t)
  async function arm() {
    await guest.getByRole('button', {name: 'Begin connection test'}).click()
    await guest.waitForResponse('**/api/probe/acknowledge')
    await setPageHidden(guest, true)
  }
  await arm()
  await move(venue)
  await click('Update DNS and measure')
  await host.getByText(/DNS update verified/).waitFor()
  await setPageHidden(guest, false)
  await guest.getByText('Destination verified.').waitFor()
  await host.getByText(/Phone page hidden/).waitFor()
  const outbound = (await save()).moves[1].updates[0]
  assert.equal(outbound.rating, 'repeat')
  assert.equal(outbound.reason, 'suspended')
  assert.ok(outbound.probe.acknowledgedMs > 0)
  await arm()
  await change(venue, {lost: true})
  await move(home)
  await setPageHidden(guest, false)
  await guest.waitForResponse('**/api/probe/acknowledge')
  await click('Español')
  await click('Actualizar DNS y medir')
  await host.getByText('Excelente', {exact: true}).waitFor()
  const {moves} = await save('Guardar resultados')
  assert.deepEqual(moves.map(move => move.alias), ['A', 'B', 'A'])
  assert.deepEqual(moves[1].updates[0], outbound)
  const [back] = moves[2].updates
  assert.equal(back.outcome, 'applied')
  assert.equal(back.responseMs, null)
  assert.equal(back.rating, 'excellent')
  assert.ok(back.probe.events.some(event => event.kind === 'visible'))
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('a host can cancel an unreachable phone without cancelling the write or a later test', windows, async t => {
  const {host, guest, click, move, save, status} = await dashboard(t)
  const begin = guest.getByRole('button', {name: 'Begin connection test'})
  await begin.click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await guest.route('**/api/probe/challenge', route => route.abort())
  await move(venue)
  await click('Update DNS and measure')
  await host.getByText(/DNS update verified/).waitFor()
  await host.getByText(/Waiting for the returning phone/).waitFor()
  await click('Español')
  const cancel = host.getByRole('button', {name: 'Cancelar medición'})
  const request = host.waitForRequest('**/api/cancel-probe')
  await cancel.click()
  await host.getByText(/Prueba cancelada/).first().waitFor()
  assert.ok(await cancel.evaluate(el => el.matches(':focus')))
  await guest.unroute('**/api/probe/challenge')
  await guest.getByText('Test cancelled.').waitFor()
  const [update] = (await save('Guardar resultados')).moves[1].updates
  assert.equal(update.outcome, 'applied')
  assert.equal(update.reason, 'cancelled')
  assert.equal(update.probe.acknowledgedMs, null)
  await guest.reload()
  await begin.click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  const stale = await request
  const cancelAgain = origin => fetch(stale.url(), {method: 'POST', headers: {origin,
    'x-trial-probe': stale.headers()['x-trial-probe']}})
  assert.equal((await cancelAgain(new URL(guest.url()).origin)).status, 403)
  assert.equal((await cancelAgain(new URL(host.url()).origin)).status, 409)
  assert.equal((await status()).probe.state, 'armed')
})

test('the dashboard rates only T4 at each inclusive threshold and keeps uncertain attempts separate', windows, async t => {
  const {host, guest, click, move, save, status} = await dashboard(t)
  await guest.getByRole('button', {name: 'Begin connection test'}).click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move(venue)
  await click('Update DNS and measure')
  await host.getByText('Excellent', {exact: true}).waitFor()
  // Replay the launcher response at exact elapsed times that are not
  // reproducible with a real network. Exercise the rendered view and file.
  const snapshot = await status()
  const [original] = snapshot.moves[1].updates
  snapshot.moves[1].updates = [
    ...[60000, 60001, 120000, 120001, 300000, 300001].map(acknowledgedMs => ({
      ...original, probe: {...original.probe, acknowledgedMs},
    })),
    {...original, outcome: 'unknown', responseMs: null},
    {...original, probe: undefined},
    {...original, probe: {...original.probe, state: 'expired', acknowledgedMs: null}},
  ]
  await host.route('**/api/status', route => route.fulfill({json: snapshot}))
  await host.getByText('Attempt 9', {exact: true}).waitFor()
  const {updates} = (await save()).moves[1]
  assert.deepEqual(updates.map(update => update.rating), [
    'excellent', 'acceptable', 'acceptable', 'investigate', 'investigate', 'reassess', 'repeat', 'repeat', 'repeat',
  ])
  await host.getByLabel('Persistent failure observed').check()
  const [last] = (await save()).moves[1].updates.slice(-1)
  assert.equal(last.rating, 'reassess')
  assert.equal(last.probe.acknowledgedMs, null)
  assert.equal(last.reason, 'persistent')
})

test('an interrupted sample series stays inconclusive through a superseding move', windows, async t => {
  const {host, guest, click, move, save, status} = await dashboard(t)
  await guest.getByRole('button', {name: 'Begin connection test'}).click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move(venue)
  await guest.route('**/api/probe/challenge', route => route.abort())
  await click('Update DNS and measure')
  await host.getByText(/DNS update verified/).waitFor()
  await move(home)
  await guest.unroute('**/api/probe/challenge')
  await guest.getByText('Reconnect on the phone and try again.').waitFor()
  const first = (await save()).moves[1].updates[0]
  assert.equal(first.reason, 'superseded')
  assert.equal(first.probe.acknowledgedMs, null)
  await move(venue)
  await guest.clock.install()
  await guest.clock.pauseAt(new Date(Date.now() + 3000))
  await guest.reload()
  await guest.getByRole('button', {name: 'Begin connection test'}).click()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move(home)
  await click('Update DNS and measure')
  await host.getByText(/DNS update verified/).waitFor()
  await new Promise(resolve => setTimeout(resolve, 3800))
  await guest.clock.fastForward(5000)
  await guest.clock.resume()
  await guest.getByText('Destination verified.').waitFor()
  await host.getByText(/Long gap/).waitFor()
  const update = (await save()).moves.at(-1).updates[0]
  assert.equal(update.rating, 'repeat')
  assert.equal(update.reason, 'gap')
  assert.deepEqual((await status()).moves[1].updates[0].probe, first.probe)
})
