import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../server/src/app.ts'
import { connectDatabase } from '../server/src/database/connect.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { disposableProject } from './disposable-project.mts'

test('guests join and return to the same team through the party link', async t => {
  const { run, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db)
  t.after(async () => { await app.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const list = () => app.inject({ method: 'GET', url: base + '/teams' })
  const otherGame = await db.insertInto('games').values({name: 'A different party'}).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('teams').values({game_id: otherGame.id, display_name: 'Other guests'}).execute()
  const initial = await list()
  assert.equal(initial.statusCode, 200)
  assert.deepEqual(initial.json(), {teams: [
    {id: fixtureId(2), displayName: 'Birthday Crew', alreadyJoined: false},
    {id: fixtureId(3), displayName: 'Party Guests', alreadyJoined: false},
  ]})

  const join = (teamId, pin, gameBase = base) => app.inject({
    method: 'POST', url: gameBase + '/teams/' + teamId + '/join', payload: {pin},
  })
  const guestId = fixtureId(3)
  const wrong = await join(guestId, 'xxxx')
  assert.equal(wrong.statusCode, 400)
  const pins = settings('team-pins.env')
  const guestPin = pins.PARTY_GUESTS_PIN
  const wrongPin = guestPin === '0000' ? '0001' : '0000'
  assert.equal((await join(guestId, wrongPin)).json().code, 'invalid_pin')
  const first = await join(guestId, guestPin)
  assert.equal(first.statusCode, 200)
  const cookie = first.headers['set-cookie']
  assert.ok(/; Secure/i.test(cookie), 'cookie must be secure')
  assert.ok(/; HttpOnly/i.test(cookie), 'cookie must be HTTP-only')
  assert.ok(/; SameSite=Strict/i.test(cookie), 'cookie must be same-site')
  assert.equal(first.headers['cache-control'], 'private, no-store')
  const session = first.json()
  assert.deepEqual(session.team, {id: guestId, displayName: 'Party Guests'})
  assert.ok(session.boardId)
  assert.ok(session.sessionId)
  const read = (credential, gameBase = base) => app.inject({
    method: 'GET', url: gameBase + '/session', headers: {cookie: credential.split(';')[0]},
  })
  assert.deepEqual((await read(cookie)).json(), session)
  assert.equal((await list()).json().teams[1].alreadyJoined, true)
  const second = await join(guestId, guestPin)
  assert.equal(second.json().boardId, session.boardId)
  assert.notEqual(second.json().sessionId, session.sessionId)
  assert.deepEqual((await read(cookie)).json(), session)
  const otherBase = '/api/games/' + otherGame.id
  assert.equal((await read(cookie, otherBase)).statusCode, 401)
  assert.equal((await join(guestId, guestPin, otherBase)).statusCode, 401)
  assert.equal((await join(fixtureId(2), pins.BIRTHDAY_CREW_PIN)).json().team.displayName, 'Birthday Crew')

  await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', session.sessionId).execute()
  assert.equal((await read(cookie)).json().code, 'session_expired')
  await db.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', second.json().sessionId).execute()
  assert.equal((await read(second.headers['set-cookie'])).statusCode, 401)
  run('local:seed')
  const rejoined = await join(guestId, guestPin)
  assert.equal(rejoined.json().boardId, session.boardId)
  run('local:seed')
  assert.deepEqual((await read(rejoined.headers['set-cookie'])).json(), rejoined.json())

  for (let attempt = 0; attempt < 5; attempt++) {
    await join(guestId, wrongPin)
  }
  const limited = await join(guestId, guestPin)
  assert.equal(limited.statusCode, 429)
  assert.equal(limited.json().code, 'too_many_guesses')
  assert.ok(Number(limited.headers['retry-after']) > 0)
  assert.deepEqual((await read(rejoined.headers['set-cookie'])).json(), rejoined.json())
})
