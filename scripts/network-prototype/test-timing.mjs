import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { configure, launch, setNetworks, trialBrowser, trialDirectory, trialRequests } from './fixture.mjs'

async function dashboard(t) {
  const directory = await trialDirectory(t)
  const match = ['127.0.0.1']
  const publish = changes => writeFile(join(directory, 'dns.json'), JSON.stringify({host: match, a: match, b: match, ...changes}))
  await publish({host: 'ENOTFOUND', b: ['192.168.0.77']})
  await writeFile(join(directory, 'peer.txt'), '192.168.0.4')
  const {ca, url} = await configure(directory, 'trial.example.test')
  const {origin} = await launch(t, directory, {
    env: {NODE_OPTIONS: ['isolated-dns.mjs', 'isolated-peer.mjs'].map(file => '--import=' + new URL(file, import.meta.url).href).join(' ')},
  })
  const host = await (await trialBrowser(t, ca)).newPage({locale: 'en', viewport: {width: 320, height: 600}})
  host.setDefaultTimeout(6000)
  await host.goto(origin)
  await host.addStyleTag({content: 'html {font-size: 125%}'})
  const click = name => host.getByRole('button', {name, exact: true}).click()
  async function save(name = 'Save results') {
    const [file] = await Promise.all([host.waitForEvent('download'), click(name)])
    const stream = await file.createReadStream()
    let json = ''
    for await (const chunk of stream) json += chunk
    for (const secret of ['127.0.', '192.168.', 'example.test', 'Wi-Fi', 'wifi', 'PRIVATE KEY', 'https://']) {
      assert.ok(!json.includes(secret))
    }
    return JSON.parse(json)
  }
  return {host, click, save, publish, origin, directory, send: trialRequests(url, ca)}
}

test('manual DNS save starts independent host and authority timings after listener startup', async t => {
  const {host, click, save, publish, origin} = await dashboard(t)
  await host.getByText(/Stale.*192.168.0.77/).waitFor()
  const [initial] = (await save()).moves
  assert.ok(initial.listenerMs > 0)
  assert.equal(initial.manualSaveMs, null)
  assert.equal(initial.hostMs, null)
  assert.equal(initial.authoritativeMs, null)
  await publish({delay: 900})
  await click('Mark DNS saved')
  await host.getByText('Network ready', {exact: true}).waitFor()
  const [move] = (await save()).moves
  assert.equal(move.listenerMs, initial.listenerMs)
  assert.ok(move.manualSaveMs > move.listenerMs)
  assert.ok(move.authoritativeMs >= 0 && move.hostMs - move.authoritativeMs >= 800)
  assert.equal(move.retryIntervalMs, 5000)
  assert.deepEqual(move.checks.map(check => check.trigger), ['startup', 'save'])
  assert.deepEqual(move.checks[0].authorities, ['match', 'mismatch'])
  assert.equal(move.checks[0].host, 'missing')
  const headers = {origin, 'x-network-selection': (await (await fetch(origin + '/api/status')).json()).selection}
  const mark = extra => fetch(origin + '/api/dns-saved', {method: 'POST', headers: {...headers, ...extra}})
  assert.equal((await mark({origin: 'https://example.test'})).status, 403)
  assert.equal((await mark({})).status, 409)
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})

test('round trip keeps the first remote guest of each kind with its own move and DNS samples', async t => {
  const {host, click, save, publish, directory, send} = await dashboard(t)
  const home = {adapter: 'Wi-Fi', address: '127.0.0.1', guid: 'wifi', profile: 'A',
    interfaceType: 71, physical: true, connected: true, metric: 12}
  const venue = {...home, address: '127.0.0.2', profile: 'Private venue'}
  async function connect(network, session) {
    const response = await send('/api/connect', session, undefined, 'POST', network.address)
    assert.equal(response.status, 200)
    return session ?? response.headers['set-cookie'][0].split(';')[0]
  }
  const cookie = await connect(home)
  await setNetworks(directory, [venue])
  await click('Change network')
  await click('Confirm network')
  await host.getByRole('button', {name: 'Change network'}).waitFor()
  await click('Mark DNS saved')
  await host.getByRole('button', {name: 'DNS save marked'}).waitFor()
  const first = await connect(venue)
  await connect(venue, first)
  await host.getByText('Remote sessions · 1').waitFor()
  const partial = (await save()).moves.at(-1)
  assert.ok(partial.freshMs > 0)
  assert.equal(partial.returningMs, null)
  assert.equal(partial.rating, 'repeat')
  await connect(venue, cookie)
  await connect(venue, cookie)
  assert.equal((await send('/api/results', cookie, {stage: 'preparationFailed', retries: 1}, 'POST', venue.address)).status, 204)
  await host.getByLabel('Fresh attempt').selectOption('gap')
  await publish({a: [venue.address], b: [venue.address], host: [venue.address], delay: 3200})
  await click('Recheck')
  await host.getByText('Checking DNS…').waitFor()
  await click('Español')
  await click('Cambiar red')
  await setNetworks(directory, [home])
  await click('Buscar redes')
  await host.getByRole('radio', {name: /127.0.0.1/}).waitFor()
  await publish({})
  await click('Confirmar red')
  await host.getByRole('button', {name: 'Cambiar red'}).waitFor()
  await connect(home, cookie)
  await click('Marcar DNS guardado')
  await host.getByText('Red lista', {exact: true}).waitFor()
  await host.getByText('Sin medición', {exact: true}).first().waitFor()
  const record = await save('Guardar resultados')
  assert.deepEqual(record.moves.map(move => move.alias), ['A', 'B', 'A'])
  const [initial, outbound, back] = record.moves
  assert.equal(initial.freshMs, null)
  assert.equal(outbound.freshMs, partial.freshMs)
  assert.ok(outbound.returningMs > outbound.freshMs)
  assert.equal(outbound.hostMs, null)
  assert.equal(outbound.freshObservation, 'gap')
  assert.equal(outbound.checks.at(-1).trigger, 'manual')
  assert.equal(outbound.checks.at(-1).superseded, true)
  assert.equal(back.freshMs, null)
  assert.equal(back.returningMs, null)
  assert.ok(back.hostMs > 0)
  assert.equal(back.rating, 'repeat')
  assert.equal(record.results[0].move, 2)
  assert.equal(record.failures, 1)
  assert.equal(record.retries, 1)
  assert.ok(!JSON.stringify(record).includes('Private venue'))
})

test('timing needs two observed attempts and grades the slower connection, keeping upper bounds separate', async t => {
  const {host, send, click, publish, save} = await dashboard(t)
  const before = await send('/api/connect', undefined, undefined, 'POST', '127.0.0.1')
  const cookie = before.headers['set-cookie'][0].split(';')[0]
  await click('Change network')
  await click('Confirm network')
  await host.getByRole('button', {name: 'Change network'}).waitFor()
  await publish({})
  await click('Mark DNS saved')
  await host.getByText('Network ready', {exact: true}).waitFor()
  await send('/api/connect', cookie, undefined, 'POST', '127.0.0.1')
  await send('/api/connect', undefined, undefined, 'POST', '127.0.0.1')
  await host.getByText('Remote sessions · 2').waitFor()
  const unconfirmed = (await save()).moves.at(-1)
  assert.equal(unconfirmed.rating, 'repeat')
  assert.ok(unconfirmed.freshMs > unconfirmed.returningMs)
  await host.getByLabel('Returning attempt').selectOption('prompt')
  await host.getByLabel('Fresh attempt').selectOption('late')
  await host.getByText(/Upper bound/).first().waitFor()
  const late = (await save()).moves.at(-1)
  assert.equal(late.freshObservation, 'late')
  assert.equal(late.freshUpperBound, true)
  assert.equal(late.slowerMs, null)
  assert.equal(late.rating, 'repeat')
  await click('Español')
  await host.getByLabel('Intento nuevo').selectOption('prompt')
  await host.getByText('Excelente', {exact: true}).waitFor()
  const conclusive = (await save('Guardar resultados')).moves.at(-1)
  assert.equal(conclusive.slowerMs, unconfirmed.freshMs)
  assert.equal(conclusive.rating, 'excellent')
  assert.equal(conclusive.trust, 'test-only')
  await host.getByLabel('Intento nuevo').selectOption('persistent')
  const failure = (await save('Guardar resultados')).moves.at(-1)
  assert.equal(failure.rating, 'reassess')
  assert.equal(failure.slowerMs, null)
  assert.ok(await host.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth))
})
