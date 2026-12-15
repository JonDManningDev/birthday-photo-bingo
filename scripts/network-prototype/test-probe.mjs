import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { configure, dnsPublisher, launch, setPageHidden, trialBrowser, trialDirectory, trialRequests } from './fixture.mjs'

import { env, provider, record, setup as setupProvider, windows } from './provider-fixture.mjs'

async function setup(t, timed = true) {
  const directory = await trialDirectory(t)
  const peer = address => writeFile(join(directory, 'peer.txt'), address)
  await peer('192.168.0.3')
  const {ca, url} = await configure(directory, timed ? record.name : 'localhost')
  if (timed) {
    await provider(directory)
    await dnsPublisher(directory)({})
    setupProvider(directory)
  }
  const {origin} = await launch(t, directory, {
    env: {NODE_OPTIONS: (timed ? env.NODE_OPTIONS + ' ' : '') + '--import=' + new URL('isolated-peer.mjs', import.meta.url).href},
  })
  const browser = await trialBrowser(t, ca)
  const guest = await browser.newPage({locale: 'en', viewport: {width: 320, height: 550}})
  guest.setDefaultTimeout(6000)
  await guest.goto(url)
  await guest.addStyleTag({content: 'html {font-size: 125%}'})
  await guest.getByText('No photos yet.').waitFor()
  const click = name => guest.getByRole('button', {name, exact: true}).click()
  const status = async () => (await fetch(origin + '/api/status')).json()
  async function move() {
    const {networks} = await status()
    const response = await fetch(origin + '/api/network/confirm', {method: 'POST',
      headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({id: networks[0].id})})
    assert.equal((await response.json()).listener, 'ready')
  }
  async function dispatch() {
    const review = await fetch(origin + '/api/cloudflare/check', {method: 'POST', headers: {origin}})
    const response = await fetch(origin + '/api/cloudflare/update', {method: 'POST',
      headers: {origin, 'x-network-selection': (await status()).selection, 'x-dns-review': review.headers.get('x-dns-review')}})
    assert.equal(response.status, 200)
  }
  const request = trialRequests(url, ca)
  const send = (path, cookie) => request(path, cookie, undefined, undefined, '127.0.0.1')
  return {browser, guest, click, peer, url, status, move, dispatch, send}
}

test('the armed phone keeps checking through baseline and verifies a new listener with its earlier photos', windows, async t => {
  const {guest, url, click, move, dispatch, status, send} = await setup(t)
  const [cookie] = await guest.context().cookies(url)
  const owner = cookie.name + '=' + cookie.value
  await guest.getByLabel('Take a photo').setInputFiles('prototype-assets/board-en-preview.png')
  const link = guest.getByRole('link', {name: 'Open photo 1'})
  await link.waitFor()
  const [photo] = JSON.parse((await send('/api/gallery', owner)).data)
  await click('Begin connection test')
  await guest.getByText(/Test armed/).waitFor()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move()
  await guest.waitForResponse('**/api/probe/acknowledge')
  await guest.getByRole('button', {name: 'Cancel test'}).waitFor()
  await dispatch()
  await guest.getByText('Destination verified.').waitFor()
  assert.equal((await status()).remoteDevices, 1)
  await link.waitFor()
  assert.deepEqual(JSON.parse((await send('/api/gallery', owner)).data), [photo])
  const fresh = await send('/api/connect')
  const other = fresh.headers['set-cookie'][0].split(';')[0]
  for (const suffix of ['', '/thumbnail']) {
    const path = '/api/photos/' + photo + suffix
    assert.equal((await send(path, owner)).status, 200)
    assert.equal((await send(path, other)).status, 404)
  }
})

test('Spanish phone reports offline attempts, delayed replies and foreground gaps, and cancels without overlap', async t => {
  const {guest, click, status} = await setup(t, false)
  await click('Español')
  const begin = guest.getByRole('button', {name: 'Iniciar prueba de conexión'})
  const position = await begin.evaluate(element => element.offsetTop)
  await begin.click()
  await guest.getByText(/Prueba activa/).waitFor()
  const ack = '**/api/probe/acknowledge'
  const challenge = '**/api/probe/challenge'
  await guest.waitForResponse(ack)
  const held = Promise.withResolvers()
  const started = Promise.withResolvers()
  await guest.route(challenge, async () => {
    started.resolve()
    await held.promise
    // The browser timeout has already aborted this request.
  }, {times: 1})
  await started.promise
  const failed = Promise.withResolvers()
  await guest.route(challenge, async route => {
    await route.abort()
    failed.resolve()
  }, {times: 1})
  await guest.getByText('Reintentando la conexión…').waitFor()
  await failed.promise
  held.resolve()
  await setPageHidden(guest, true)
  const paused = (await status()).probe.events.length
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal((await status()).probe.events.length, paused)
  const resumed = guest.waitForResponse(ack)
  await setPageHidden(guest, false)
  await resumed
  const {events} = (await status()).probe
  for (const kind of ['timeout', 'failed', 'hidden', 'visible']) assert.ok(events.some(event => event.kind === kind), kind)
  const attempts = events.filter(event => event.kind === 'attempt')
  assert.ok(attempts.some(event => event.intervalMs >= 2400 && event.missed >= 1))
  const cancel = guest.getByRole('button', {name: 'Cancelar prueba'})
  assert.equal(await cancel.evaluate(element => element.offsetTop), position)
  assert.ok(await cancel.evaluate(element => element.matches(':focus')))
  const cancelled = guest.waitForResponse('**/api/probe/cancel')
  await cancel.click()
  assert.equal((await cancelled).status(), 204)
  await guest.getByText('Prueba cancelada.').waitFor()
  await guest.getByText('Todavía no hay fotos.').waitFor()
  assert.ok(await guest.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
  const after = await status()
  assert.equal(after.probe.state, 'cancelled')
  await new Promise(resolve => setTimeout(resolve, 1100))
  assert.deepEqual((await status()).probe, after.probe)
})

test('only the armed session can acknowledge its latest challenge on the dispatched listener', windows, async t => {
  const {browser, guest, peer, url, move, dispatch, status} = await setup(t)
  const other = await browser.newPage()
  await other.goto(url)
  await other.getByText('No photos yet.').waitFor()
  async function connect(page) {
    const response = await page.evaluate(async () => {
      const connected = await fetch('/api/connect', {method: 'POST'})
      return {scope: connected.headers.get('x-trial-scope'), listener: connected.headers.get('x-trial-listener'),
        runId: (await connected.json()).runId, test: globalThis.crypto.randomUUID()}
    })
    function send(action, data = {}, marker) {
      return page.evaluate(async ({action, response, data, marker}) => {
        const {scope, listener, runId, test} = response
        const result = await fetch('/api/probe/' + action, {method: 'POST',
          headers: {'content-type': 'application/json', 'x-trial-scope': scope, 'x-trial-listener': listener,
            ...(marker && {'x-probe-marker': marker})},
          body: JSON.stringify({runId, test, ...data})})
        return {status: result.status, body: result.status === 204 ? null : await result.json()}
      }, {action, response, data, marker})
    }
    return {send, ...response}
  }
  const first = await connect(guest)
  const second = await connect(other)
  const wrongRun = first.runId === '123456' ? '654321' : '123456'
  assert.equal((await first.send('arm', {runId: wrongRun})).status, 401)
  await peer('192.168.0.2')
  assert.equal((await first.send('arm')).status, 403)
  await peer('192.168.0.3')
  assert.equal((await first.send('arm')).status, 204)
  assert.equal((await second.send('arm')).status, 409)
  const attempt = sequence => ({sequence, offset: sequence - 1, events: [{kind: 'attempt', atMs: sequence * 1000}]})
  let marker
  async function challenge(sequence) {
    const {body, status} = await first.send('challenge', attempt(sequence), marker)
    assert.equal(status, 200)
    marker = body.marker
    return {sequence, nonce: body.nonce}
  }
  const receipt = next => first.send('acknowledge', next)
  const old = await challenge(1)
  await move()
  assert.equal((await receipt(old)).status, 409)
  const before = await challenge(2)
  await dispatch()
  assert.equal((await receipt(before)).body.destination, false)
  assert.equal((await status()).probe.acknowledgedMs, null)
  // Replaying a pre-dispatch sample with a new sequence cannot prove a fresh exchange.
  assert.equal((await first.send('challenge', {...attempt(2), sequence: 3})).status, 409)
  assert.equal((await first.send('challenge', {...attempt(3), events: []})).status, 409)
  const earlier = await challenge(3)
  const latest = await challenge(4)
  assert.equal((await receipt(earlier)).status, 409)
  assert.equal((await second.send('acknowledge', {...latest, test: first.test})).status, 409)
  await peer('127.0.0.1')
  assert.equal((await receipt(latest)).status, 403)
  await peer('192.168.0.3')
  assert.equal((await receipt({...latest, runId: wrongRun})).status, 401)
  assert.equal((await receipt(latest)).body.destination, true)
  assert.equal((await receipt(latest)).status, 409)
  const {probe, moves} = await status()
  assert.ok(probe.acknowledgedMs > 0)
  assert.deepEqual(moves[1].updates[0].probe, probe)
})

test('the same phone recovers a lost destination reply without changing T4', windows, async t => {
  const {guest, click, move, dispatch, status} = await setup(t)
  await click('Begin connection test')
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move()
  const network = await guest.context().newCDPSession(guest)
  await network.send('Fetch.enable', {patterns: [{urlPattern: '*/api/probe/acknowledge', requestStage: 'Response'}]})
  let verified
  network.on('Fetch.requestPaused', async ({requestId}) => {
    const {body} = await network.send('Fetch.getResponseBody', {requestId})
    if (!verified && JSON.parse(Buffer.from(body, 'base64').toString()).destination) {
      verified = (await status()).probe
      await network.send('Fetch.failRequest', {requestId, errorReason: 'ConnectionClosed'})
    } else await network.send('Fetch.continueRequest', {requestId})
  })
  await dispatch()
  await guest.getByText('Retrying the party link…').waitFor()
  assert.ok(verified.acknowledgedMs > 0)
  await guest.getByText('Destination verified.').waitFor()
  assert.deepEqual((await status()).probe, verified)
})

test('a late destination reply cannot signal success after the listener has been retired', {...windows, timeout: 20000}, async t => {
  const {guest, click, move, dispatch} = await setup(t)
  await click('Begin connection test')
  await guest.waitForResponse('**/api/probe/acknowledge')
  await move()
  const network = await guest.context().newCDPSession(guest)
  await network.send('Fetch.enable', {patterns: [{urlPattern: '*/api/probe/acknowledge', requestStage: 'Response'}]})
  const held = Promise.withResolvers()
  network.on('Fetch.requestPaused', async ({requestId}) => {
    const {body} = await network.send('Fetch.getResponseBody', {requestId})
    if (JSON.parse(Buffer.from(body, 'base64').toString()).destination) held.resolve(requestId)
    else await network.send('Fetch.continueRequest', {requestId})
  })
  await dispatch()
  const requestId = await held.promise
  await move()
  await network.send('Fetch.continueRequest', {requestId})
  await guest.getByText('Reconnect on the phone and try again.').waitFor()
  assert.equal(await guest.getByText('Destination verified.').isVisible(), false)
})

test('a lost arm reply is reconciled without starting another test', async t => {
  const {guest, click, status} = await setup(t, false)
  const network = await guest.context().newCDPSession(guest)
  await network.send('Fetch.enable', {patterns: [{urlPattern: '*/api/probe/arm', requestStage: 'Response'}]})
  let dropped = false
  network.on('Fetch.requestPaused', async ({requestId, responseStatusCode}) => {
    if (!dropped && responseStatusCode === 204) {
      dropped = true
      await network.send('Fetch.failRequest', {requestId, errorReason: 'ConnectionClosed'})
    } else await network.send('Fetch.continueRequest', {requestId})
  })
  await click('Begin connection test')
  await guest.getByText(/Test armed/).waitFor()
  assert.ok(dropped)
  assert.equal((await status()).probe.number, 1)
  await click('Cancel test')
  await guest.getByText('Test cancelled.').waitFor()
})

test('losing the session during a probe clears private photos and revalidates the run', async t => {
  const {guest, click} = await setup(t, false)
  await guest.getByLabel('Take a photo').setInputFiles('prototype-assets/board-en-preview.png')
  const photo = guest.getByRole('link', {name: 'Open photo 1'})
  await photo.waitFor()
  const release = Promise.withResolvers()
  await guest.route('**/api/connect', async route => {
    await release.promise
    await route.continue()
  })
  await click('Begin connection test')
  await guest.waitForResponse('**/api/probe/acknowledge')
  await guest.context().clearCookies()
  const lost = await guest.waitForResponse('**/api/probe/challenge')
  assert.equal(lost.status(), 401)
  await guest.getByText('Connecting…').waitFor()
  assert.equal(await guest.getByRole('heading', {name: 'Connected'}).count(), 0)
  assert.equal(await guest.locator('strong').textContent(), '')
  assert.equal(await photo.count(), 0)
  release.resolve()
  await guest.getByText('No photos yet.').waitFor()
  assert.equal(await photo.count(), 0)
})

test('a suspended page stops after the bounded test window and can start again', async t => {
  const {guest, click} = await setup(t, false)
  await guest.clock.install()
  await click('Begin connection test')
  await guest.waitForResponse('**/api/probe/acknowledge')
  await guest.clock.fastForward('16:00')
  await guest.getByText('Test timed out. Start again.').waitFor()
  await click('Begin connection test')
  await guest.getByText(/Test armed/).waitFor()
  await click('Cancel test')
  await guest.getByText('Test cancelled.').waitFor()
})
