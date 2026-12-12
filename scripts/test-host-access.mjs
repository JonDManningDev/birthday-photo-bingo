import assert from 'node:assert/strict'
import {sql} from 'kysely'
import {test} from 'node:test'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

test('one host team grants independent controls per device', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:setup', 'pipe')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  t.after(() => db.destroy())
  const pin = '0425'
  const start = (value = pin, appUrl = 'https://photos.example.test/') => {
    const server = createApp(db, undefined, undefined, {...env, HOST_PIN: value, APP_URL: appUrl})
    t.after(() => server.close())
    return server
  }
  const app = start()
  await t.test('reject private or invalid invitation destinations at startup', async () => {
    for (const bad of [
      'https://guest:secret@example.test/', 'https://example.test/?game=other', 'https://example.test/#view=host',
      'https://example.test/host', 'http://example.test/', 'file:///secret', 'plain text',
    ]) await assert.rejects(start(pin, bad).ready(), /^Error: APP_URL must be the public HTTPS root URL\.$/)
  })
  const game = (await app.inject({url: '/api/games/current'})).json().id
  const base = '/api/games/' + game
  const post = (path, payload, cookie = '', server = app) => server.inject({
    method: 'POST', url: base + path, headers: {cookie}, payload,
  })
  const claim = (displayName, guess = pin) => post('/host/claim', {displayName, pin: guess})
  const owner = connectDatabase(env.MIGRATION_DATABASE_URL)
  t.after(() => owner.destroy())
  for (const bad of [1234, '12', '12345', '12AB', '1234 ', '']) {
    await assert.rejects(start(bad).ready(), /HOST_PIN must contain four digits/)
  }
  assert.equal((await post('/host/claim', {displayName: 'Family', pin, isHostTeam: true})).statusCode, 400)
  assert.equal((await post('/host/claim', {displayName: 'Family', pin: 1234})).statusCode, 400)
  assert.equal((await claim(' X ')).statusCode, 400)
  assert.equal((await claim('x'.repeat(31))).statusCode, 400)
  assert.equal((await claim('Family', '2222')).statusCode, 401)
  await sql`alter table host_sessions add constraint fail_grant check(false)`.execute(owner)
  try {
    const failed = await claim('Family')
    assert.equal(failed.statusCode, 503)
    assert.equal(failed.headers['set-cookie'], undefined)
    for (const table of ['teams', 'team_sessions', 'host_sessions']) {
      assert.deepEqual(await db.selectFrom(table).select('id').execute(), [])
    }
  } finally {
    await sql`alter table host_sessions drop constraint fail_grant`.execute(owner)
  }
  const guest = await post('/teams', {displayName: 'Cousins', pin: '6123', confirmPin: '6123'})
  assert.equal(guest.statusCode, 200)
  const guestCookie = guest.headers['set-cookie'].split(';')[0]
  assert.equal((await claim('  cousins  ')).json().code, 'name_taken')
  assert.equal((await post('/host/claim', {displayName: 'Family', pin}, guestCookie)).statusCode, 409)
  const claims = await Promise.all([claim('Family'), claim('Friends')])
  assert.deepEqual(claims.map(r => r.statusCode).sort(), [200, 409])
  const winner = claims.find(r => r.statusCode === 200)
  assert.equal(winner.json().team.isHostTeam, true)
  assert.ok(winner.json().hostAccess.hostSessionId)
  const cookies = winner.headers['set-cookie']
  assert.equal(cookies.length, 2)
  for (const cookie of cookies) assert.ok(cookie.includes('Path=/; Secure; HttpOnly; SameSite=Strict;'))
  assert.ok(cookies[0].endsWith('Max-Age=2592000'))
  assert.ok(cookies[1].endsWith('Max-Age=28800'))
  assert.equal(winner.headers['cache-control'], 'private, no-store')
  assert.equal((await claim('Another')).json().code, 'host_claimed')
  const both = cookies.map(c => c.split(';')[0]).join('; ')
  const member = cookies[0].split(';')[0]
  const read = (path, cookie, server = app) => server.inject({url: base + path, headers: {cookie}})
  await t.test('only active host controls can read the configured party invitation', async () => {
    const invitation = await read('/host/invitation', both)
    assert.equal(invitation.statusCode, 200)
    assert.equal(invitation.headers['cache-control'], 'private, no-store')
    assert.deepEqual(invitation.json(), {
      sessionId: winner.json().sessionId, hostSessionId: winner.json().hostAccess.hostSessionId,
      url: 'https://photos.example.test/',
    })
    assert.equal((await read('/host/invitation', member)).statusCode, 403)
    assert.equal((await read('/host/invitation', guestCookie)).statusCode, 403)
    assert.equal((await read('/host/invitation', '')).statusCode, 401)
    assert.equal((await read('/host/invitation?url=https://other.test', both)).statusCode, 400)
  })
  const review = await read('/host/readiness', both)
  assert.equal(review.statusCode, 200)
  assert.deepEqual(review.json().blockers, [])
  assert.equal(review.json().teams.find(team => team.isHostTeam).hasPin, false)
  assert.equal((await read('/host/readiness', member)).statusCode, 403)
  assert.equal((await post('/host/session', {password: 'unused'}, member)).statusCode, 400)
  for (const path of ['password', 'recovery']) {
    assert.equal((await post('/host/' + path, {}, both)).statusCode, 404)
  }

  const joinPath = '/teams/' + winner.json().team.id + '/join'
  const second = await post(joinPath, {pin})
  assert.equal(second.statusCode, 200)
  assert.equal(second.json().team.id, winner.json().team.id)
  assert.notEqual(second.json().sessionId, winner.json().sessionId)
  const phone = second.cookies.map(c => c.name + '=' + c.value).join('; ')
  assert.deepEqual((await read('/session', phone)).json(), second.json())
  assert.equal((await read('/host/readiness', phone)).statusCode, 200)
  assert.equal((await read('/host/readiness', guestCookie + '; ' + cookies[1].split(';')[0])).statusCode, 403)
  assert.equal((await post('/host/session', {pin}, guestCookie)).statusCode, 403)
  assert.equal((await post(joinPath, {pin}, guestCookie)).statusCode, 409)
  const signOut = cookie => app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie}})
  const ended = await signOut(both)
  assert.equal(ended.statusCode, 200)
  assert.ok(ended.headers['set-cookie'].endsWith('Max-Age=0'))
  assert.deepEqual(ended.json(), {...winner.json(), hostAccess: null})
  assert.deepEqual((await read('/session', both)).json(), ended.json())
  assert.equal((await read('/host/readiness', both)).statusCode, 403)
  assert.equal((await read('/host/readiness', phone)).statusCode, 200)
  assert.equal((await claim('Another')).json().code, 'host_claimed')

  await t.test('shared throttle across claim, join and re-entry counts simultaneous failures', async () => {
    const attempts = await Promise.all([
      claim('Other', '1111'), post(joinPath, {pin: '2222'}), post('/host/session', {pin: '3333'}, member),
      post('/host/session', {pin: '4444'}, member), post('/host/session', {pin: '5555'}, member),
    ])
    // The first incorrect claim already used one guess.
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [401, 401, 401, 401, 429])
    for (const result of [await claim('Another'), await post(joinPath, {pin}), await post('/host/session', {pin}, member)]) {
      assert.equal(result.statusCode, 429)
      assert.ok(Number(result.headers['retry-after']) > 0)
      assert.equal(result.headers['set-cookie'], undefined)
    }
  })

  const resumed = start()
  assert.deepEqual((await read('/session', phone, resumed)).json(), second.json())
  const parentExpiry = new Date(Date.now() + 3_600_000)
  await db.updateTable('team_sessions').set({expires_at: parentExpiry}).where('id', '=', winner.json().sessionId).execute()
  const renew = () => post('/host/session', {pin}, member, resumed)
  const replies = await Promise.all([renew(), renew()])
  for (const reply of replies) {
    assert.equal(reply.statusCode, 200)
    assert.equal(reply.json().hostAccess.expiresAt, parentExpiry.toISOString())
  }
  const renewed = replies.map(r => member + '; ' + r.headers['set-cookie'].split(';')[0])
  const restored = await Promise.all(renewed.map(cookie => read('/host/readiness', cookie, resumed)))
  assert.deepEqual(restored.map(r => r.statusCode).sort(), [200, 403])
  const latest = renewed[restored.findIndex(r => r.statusCode === 200)]
  await db.updateTable('host_sessions').set({expires_at: new Date(0)}).where('team_session_id', '=', winner.json().sessionId).execute()
  assert.equal((await read('/host/readiness', latest, resumed)).statusCode, 403)
  assert.deepEqual((await read('/session', latest, resumed)).json(), ended.json())
  assert.equal((await renew()).statusCode, 200)
  await db.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', winner.json().sessionId).execute()
  assert.equal((await renew()).statusCode, 401)

  await t.test('rotating the PIN and reverting it never reactivates a revoked host grant', async () => {
    const changed = start('5101')
    const context = (await read('/session', phone, changed)).json()
    assert.deepEqual(context, {...second.json(), hostAccess: null})
    assert.equal((await read('/host/readiness', phone, changed)).statusCode, 403)
    assert.equal((await post('/host/session', {pin}, phone, changed)).statusCode, 401)
    const signedIn = await post('/host/session', {pin: '5101'}, phone, changed)
    assert.equal(signedIn.statusCode, 200)
    assert.equal(signedIn.json().sessionId, context.sessionId)
    const reverted = start()
    assert.deepEqual((await read('/session', phone, reverted)).json(), context)
    assert.deepEqual((await read('/session', guestCookie, reverted)).json(), guest.json())
    assert.equal((await post('/host/session', {pin}, phone, reverted)).statusCode, 200)
  })
})
