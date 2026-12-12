import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {existsSync, renameSync} from 'node:fs'
import {join as path} from 'node:path'
import {sql} from 'kysely'
import { test } from 'node:test'
import { createApp } from '../server/src/app.ts'
import { connectDatabase } from '../server/src/database/connect.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'
import { disposableProject } from './disposable-project.mts'

test('the current lobby creates a guest team and its creator membership together', async t => {
  const {run, settings, cleanup, env: project} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:party')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  const app = createApp(db, undefined, undefined, env)
  t.after(async () => { await app.close(); await db.destroy() })
  const {id} = (await app.inject({url: '/api/games/current'})).json()
  const base = '/api/games/' + id
  const create = (payload, headers) => app.inject({method: 'POST', url: base + '/teams', payload, headers})
  const payload = {displayName: ' Cousins ', pin: '0123', confirmPin: '0123'}
  const lobby = etag => app.inject({url: base + '/teams', headers: etag ? {'if-none-match': etag} : {}})
  const empty = await lobby()
  assert.deepEqual(empty.json(), {teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
  assert.ok(empty.headers.etag)
  assert.equal((await lobby(empty.headers.etag)).statusCode, 304)
  assert.equal((await app.inject({url: base + '/teams?private=true'})).statusCode, 400)
  const first = await create(payload)
  assert.equal(first.statusCode, 200)
  const {sessionId, team} = first.json()
  assert.deepEqual(first.json(), {
    sessionId, team: {id: team.id, displayName: 'Cousins', isHostTeam: false},
    game: {id, phase: 'before_start'}, boardId: null, hostAccess: null,
  })
  const arrived = await lobby(empty.headers.etag)
  assert.equal(arrived.statusCode, 200)
  assert.deepEqual(arrived.json(), {...empty.json(), teams: [team]})
  assert.notEqual(arrived.headers.etag, empty.headers.etag)
  const rows = await db.selectFrom('teams').selectAll().execute()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].pin_hash, null)
  assert.ok(rows[0].pin_ciphertext && rows[0].pin_ciphertext !== payload.pin)
  assert.deepEqual(await db.selectFrom('team_sessions').select('id').execute(), [{id: sessionId}])
  const headers = {cookie: first.headers['set-cookie'].split(';')[0]}
  assert.deepEqual((await app.inject({url: base + '/session', headers})).json(), first.json())
  await t.test('a second device joins after restart and retries keep the first session and expiry', async () => {
    const reopened = createApp(db, undefined, undefined, settings('services.env'))
    t.after(() => reopened.close())
    const join = (pin, headers) => reopened.inject({
      method: 'POST', url: base + '/teams/' + team.id.toUpperCase() + '/join', payload: {pin}, headers,
    })
    assert.equal((await join('4321')).statusCode, 401)
    const another = await join(payload.pin)
    assert.equal(another.statusCode, 200)
    assert.notEqual(another.json().sessionId, sessionId)
    assert.deepEqual(another.json().team, team)
    const unchanged = await lobby(arrived.headers.etag)
    assert.equal(unchanged.statusCode, 304)
    assert.equal(unchanged.body, '')
    for (const member of [first, another]) {
      const reveal = await reopened.inject({
        method: 'POST', url: base + '/teams/' + team.id + '/reveal-pin',
        headers: {cookie: member.headers['set-cookie'].split(';')[0]}, payload: {sessionId: member.json().sessionId},
      })
      assert.equal(reveal.statusCode, 200)
      assert.deepEqual(reveal.json(), {pin: '0123'})
      assert.equal(reveal.headers['cache-control'], 'private, no-store')
      assert.equal(reveal.headers.etag, undefined)
    }
    const again = await join(payload.pin, headers)
    assert.deepEqual(again.json(), first.json())
    assert.equal(again.headers['set-cookie'], undefined)
    assert.equal((await db.selectFrom('team_sessions').select('id').execute()).length, 2)
  })
  await t.test('host registration reopens after removal and stale joins fail', async () => {
    const host = await db.insertInto('teams').values({game_id: id, display_name: 'Family', is_host_team: true})
      .returning(['id', 'display_name as displayName', 'is_host_team as isHostTeam']).executeTakeFirstOrThrow()
    const claimed = await lobby(arrived.headers.etag)
    assert.deepEqual(claimed.json(), {...arrived.json(), teams: [team, host], canClaimHost: false})
    await db.deleteFrom('teams').where('id', '=', host.id).execute()
    assert.deepEqual((await lobby(claimed.headers.etag)).json(), arrived.json())
    const stale = await app.inject({method: 'POST', url: base + '/teams/' + host.id + '/join', payload: {pin: env.HOST_PIN}})
    assert.equal(stale.json().code, 'team_unavailable')
    assert.equal(stale.headers['set-cookie'], undefined)
  })
  await t.test('the server refuses missing, malformed and incorrect keys without disclosing them', async () => {
    for (const key of [undefined, 'wrong', randomBytes(32).toString('base64')]) {
      const invalid = createApp(db, undefined, undefined, {...env, GUEST_PIN_KEY: key})
      await assert.rejects(invalid.ready(), error => error.message.includes('GUEST_PIN_KEY')
        && !error.message.includes(env.GUEST_PIN_KEY) && (!key || !error.message.includes(key)))
      await invalid.close()
    }
  })
  await t.test('creation rejects bad inputs, conflicting names and a stale device', async () => {
    for (const displayName of [' A ', ' ', 'x'.repeat(31)]) {
      assert.equal((await create({...payload, displayName})).json().code, 'invalid_name')
    }
    for (const pin of ['012', '00ab', '01234', 1234]) {
      assert.equal((await create({...payload, pin})).statusCode, 400)
    }
    assert.equal((await create({...payload, isHostTeam: true})).statusCode, 400)
    assert.equal((await create({...payload, confirmPin: '1111'})).json().code, 'pin_mismatch')
    assert.equal((await create({...payload, displayName: 'Others'}, headers)).json().code, 'already_joined')
    assert.equal((await create({...payload, displayName: 'COUSINS'})).json().code, 'name_taken')
    const before = await db.selectFrom('team_sessions').select('id').execute()
    const attempts = await Promise.all(['Tíos', 'TÍOS'].map(displayName => create({...payload, displayName})))
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [200, 409])
    assert.equal((await db.selectFrom('team_sessions').select('id').execute()).length, before.length + 1)
    const other = attempts.find(r => r.statusCode === 200).json().team
    const crossTeam = await app.inject({
      method: 'POST', url: base + '/teams/' + other.id + '/reveal-pin', headers, payload: {sessionId},
    })
    assert.equal(crossTeam.statusCode, 403)
    assert.deepEqual(crossTeam.json(), {code: 'forbidden', requestId: crossTeam.json().requestId})
    const tryJoin = () => app.inject({method: 'POST', url: base + '/teams/' + other.id + '/join', headers, payload: {pin: payload.pin}})
    assert.equal((await tryJoin()).json().code, 'already_joined')
    await db.updateTable('teams').set({pin_ciphertext: rows[0].pin_ciphertext}).where('id', '=', other.id).execute()
    assert.equal((await tryJoin()).statusCode, 503, 'ciphertext is bound to its team')
  })
  await t.test('a failed session insert rolls back the team', async () => {
    const admin = connectDatabase(env.MIGRATION_DATABASE_URL)
    try {
      await sql`alter table team_sessions add constraint reject_membership check (false) not valid`.execute(admin)
      const failure = await create({...payload, displayName: 'New team'})
      assert.equal(failure.statusCode, 503)
      assert.equal(failure.headers['set-cookie'], undefined)
      assert.equal(await db.selectFrom('teams').select('id').where('display_name', '=', 'New team').executeTakeFirst(), undefined)
    } finally {
      await admin.destroy()
    }
  })
  await t.test('End updates the lobby even without roster changes and closes stale creation', async () => {
    const before = await lobby()
    await db.updateTable('games').set({started_at: new Date(), ended_at: new Date()}).where('id', '=', id).execute()
    const after = await lobby(before.headers.etag)
    assert.deepEqual(after.json(), {...before.json(), phase: 'ended', canCreateTeam: false, canClaimHost: false})
    const rejected = await create({...payload, displayName: 'Late guests'})
    assert.equal(rejected.json().code, 'creation_closed')
    assert.equal(rejected.headers['set-cookie'], undefined)
    assert.equal((await lobby(after.headers.etag)).statusCode, 304)
  })
  await t.test('local setup cannot replace a missing key when regenerating services.env', async () => {
    const directory = path('.local', project.BINGO_LOCAL_PROJECT)
    const key = path(directory, 'secrets', 'guest-pin-key')
    renameSync(key, key + '.backup')
    renameSync(path(directory, 'services.env'), path(directory, 'services.env.backup'))
    assert.throws(() => run('local:services', 'pipe'), error => error.stderr.toString().includes('Restore the original'))
    assert.equal(existsSync(key), false)
  })
})

test('preparing a lobby makes a separate game without issuing boards or starting scoring', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  const link = run('local:prepare', 'pipe').toString()
  const gameId = link.match(/\?game=([0-9a-f-]{36})/)?.[1]
  assert.ok(gameId)
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  t.after(() => db.destroy())
  assert.deepEqual(await db.selectFrom('games').select(['id', 'started_at', 'ended_at']).execute(),
    [{id: gameId, started_at: null, ended_at: null}])
  assert.deepEqual(await db.selectFrom('boards').select('id').execute(), [])
  assert.deepEqual(await db.selectFrom('scoring_events').select('id').execute(), [])
  const pool = await db.selectFrom('game_challenges as c')
    .innerJoin('game_challenge_categories as a', 'a.game_challenge_id', 'c.id')
    .innerJoin('game_categories as k', 'k.id', 'a.game_category_id')
    .where('c.game_id', '=', gameId).where('k.game_id', '=', gameId).select('c.challenge_id').distinct().execute()
  assert.equal(pool.length, 16)
  const pins = settings('team-pins-' + gameId + '.env')
  assert.ok(/^\d{4}$/.test(pins.PARTY_GUESTS_PIN))

  await t.test('preparing the same game again preserves its edited pool and leaves the started fixture alone', async () => {
    await db.updateTable('game_challenges').set({title_es: 'La familia'}).where('game_id', '=', gameId).execute()
    run('local:seed')
    const snapshot = async () => Promise.all(['games', 'game_challenges', 'boards', 'scoring_events']
      .map(table => db.selectFrom(table).selectAll().orderBy('id').execute()))
    const saved = await snapshot()
    run('local:prepare', 'pipe', gameId)
    assert.deepEqual(await snapshot(), saved)
    const currentPins = settings('team-pins-' + gameId + '.env')
    assert.ok(currentPins.PARTY_GUESTS_PIN === pins.PARTY_GUESTS_PIN)
  })

  await t.test('two guests and the host team join before Start and resume after restart', async t => {
    const app = createApp(db, undefined, undefined, settings('services.env'))
    t.after(() => app.close())
    const base = '/api/games/' + gameId
    const {teams} = (await app.inject({url: base + '/teams'})).json()
    assert.deepEqual(teams.map(team => team.displayName), ['Birthday Crew', 'Party Guests'])
    const join = async (team, pin, isHostTeam) => {
      const reply = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/join', payload: {pin}})
      assert.equal(reply.statusCode, 200)
      const context = reply.json()
      assert.ok(context.sessionId)
      assert.deepEqual(context, {
        sessionId: context.sessionId, game: {id: gameId, phase: 'before_start'},
        team: {id: team.id, displayName: team.displayName, isHostTeam}, boardId: null, hostAccess: isHostTeam ? context.hostAccess : null,
      })
      const cookies = [reply.headers['set-cookie']].flat()
      assert.ok(cookies.some(cookie => cookie.includes('Max-Age=2592000')))
      assert.equal(!!context.hostAccess, isHostTeam)
      return {context, headers: {cookie: cookies.map(c => c.split(';')[0]).join('; ')}}
    }
    const first = await join(teams[1], pins.PARTY_GUESTS_PIN, false)
    const second = await join(teams[1], pins.PARTY_GUESTS_PIN, false)
    const host = await join(teams[0], settings('services.env').HOST_PIN, true)
    assert.notEqual(first.context.sessionId, second.context.sessionId)
    assert.equal((await app.inject({url: '/api/games/' + fixtureId(1) + '/session', headers: first.headers})).statusCode, 401)
    await db.destroy()
    run('local:down')
    run('local:setup')
    run('local:prepare', 'pipe', gameId)
    const env = {...settings('services.env'), ...settings('storage.env')}
    const resumed = connectDatabase(env.DATABASE_URL)
    const storage = createObjectStorage(env)
    const restarted = createApp(resumed, storage, undefined, env)
    t.after(async () => { await restarted.close(); storage.close(); await resumed.destroy() })
    for (const {context, headers} of [first, second, host]) {
      const reply = await restarted.inject({url: base + '/session', headers})
      assert.deepEqual(reply.json(), context)
    }
    await t.test('a guest reveals after restart but neither host authority nor a stale page grants access', async () => {
      const reveal = (viewer, team = second.context.team, sessionId = viewer?.context.sessionId) => restarted.inject({
        method: 'POST', url: base + '/teams/' + team.id + '/reveal-pin', headers: viewer?.headers, payload: {sessionId},
      })
      assert.ok((await reveal(second)).json().pin === pins.PARTY_GUESTS_PIN)
      assert.equal((await reveal(host)).statusCode, 403)
      assert.equal((await reveal(host, host.context.team)).statusCode, 403)
      assert.equal((await reveal(undefined, second.context.team, second.context.sessionId)).statusCode, 401)
      assert.equal((await reveal(second, second.context.team, first.context.sessionId)).json().code, 'session_changed')
      assert.equal((await reveal(second, second.context.team, 'invalid')).statusCode, 400)
    })
    await t.test('a lobby session cannot access a board, stage a photo or earn points', async () => {
      const {headers} = first
      const path = base + '/photo-upload-attempts/' + fixtureId(991)
      assert.equal((await restarted.inject({url: base + '/boards/' + fixtureId(990), headers})).statusCode, 403)
      const begin = await restarted.inject({method: 'PUT', url: path, headers, payload: {boardSpaceId: fixtureId(992)}})
      assert.equal(begin.statusCode, 409)
      assert.equal(begin.json().code, 'before_start')
      const accept = await restarted.inject({method: 'POST', url: path + '/accept', headers})
      assert.equal(accept.statusCode, 409)
      assert.equal(accept.json().code, 'before_start')
      assert.deepEqual(await resumed.selectFrom('photo_upload_attempts').select('id').execute(), [])
      assert.deepEqual(await resumed.selectFrom('scoring_events').where('game_id', '=', gameId).select('id').execute(), [])
    })
    await t.test('a private phase read tracks Start and End, even for a phone that missed Start', async () => {
      const read = (viewer, etag, url = base + '/phase') => restarted.inject({url, headers: {
        ...viewer?.headers, ...(etag && {'if-none-match': etag}),
      }})
      const lobby = await read(first)
      assert.equal(lobby.statusCode, 200)
      assert.deepEqual(lobby.json(), {phase: 'before_start', startedAt: null, endedAt: null})
      assert.equal(lobby.headers['cache-control'], 'private, no-store')
      assert.equal(lobby.headers.vary, 'Cookie')
      assert.equal(lobby.headers['x-team-session'], first.context.sessionId)
      const tag = lobby.headers.etag
      assert.ok(tag)
      assert.equal((await read(first, tag)).statusCode, 304)
      const teammate = await read(second, tag)
      assert.equal(teammate.statusCode, 200)
      assert.notEqual(teammate.headers.etag, tag)
      assert.equal((await read(null, '*')).statusCode, 401)
      assert.equal((await read(first, tag, '/api/games/' + fixtureId(1) + '/phase')).statusCode, 401)
      assert.equal((await read(first, tag, base + '/phase?teamId=guest')).statusCode, 400)

      const startedAt = '2026-12-12T00:00:00.000Z'
      const endedAt = '2026-12-12T01:00:00.000Z'
      await resumed.updateTable('games').set({started_at: new Date(startedAt)}).where('id', '=', gameId).execute()
      const playing = await read(first, tag)
      assert.deepEqual(playing.json(), {phase: 'playing', startedAt, endedAt: null})
      await resumed.updateTable('games').set({ended_at: new Date(endedAt)}).where('id', '=', gameId).execute()
      const ended = await read(first, playing.headers.etag)
      const later = await restarted.inject({method: 'POST', url: base + '/teams/' + teams[1].id + '/join', payload: {pin: pins.PARTY_GUESTS_PIN}})
      assert.equal(later.json().game.phase, 'ended')
      assert.equal(later.json().boardId, null)
      assert.deepEqual(ended.json(), {phase: 'ended', startedAt, endedAt})
      assert.deepEqual((await read(second, teammate.headers.etag)).json(), ended.json())
      await resumed.updateTable('team_sessions').set({expires_at: new Date(0)})
        .where('id', '=', first.context.sessionId).execute()
      const expired = await read(first, ended.headers.etag)
      assert.equal(expired.statusCode, 401)
      assert.equal(expired.json().code, 'session_expired')
    })
  })
})

test('guests join and return to the same team through the party link', async t => {
  const { run, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db, undefined, undefined, settings('services.env'))
  t.after(async () => { await app.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const list = () => app.inject({ method: 'GET', url: base + '/teams' })
  const otherGame = await db.insertInto('games').values({name: 'A different party'}).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('teams').values({game_id: otherGame.id, display_name: 'Other guests'}).execute()
  const initial = await list()
  assert.equal(initial.statusCode, 200)
  assert.deepEqual(initial.json(), {phase: 'playing', canCreateTeam: false, canClaimHost: false, teams: [
    {id: fixtureId(2), displayName: 'Birthday Crew', isHostTeam: true},
    {id: fixtureId(3), displayName: 'Party Guests', isHostTeam: false},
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
  const legacy = await db.selectFrom('teams').select('pin_hash').where('id', '=', guestId).executeTakeFirstOrThrow()
  const first = await join(guestId, guestPin)
  assert.equal(first.statusCode, 200)
  const cookie = first.headers['set-cookie']
  assert.ok(/; Secure/i.test(cookie), 'cookie must be secure')
  assert.ok(/; HttpOnly/i.test(cookie), 'cookie must be HTTP-only')
  assert.ok(/; SameSite=Strict/i.test(cookie), 'cookie must be same-site')
  assert.equal(first.headers['cache-control'], 'private, no-store')
  const session = first.json()
  assert.deepEqual(session.team, {id: guestId, displayName: 'Party Guests', isHostTeam: false})
  assert.deepEqual(session.game, {id: fixtureId(1), phase: 'playing'})
  assert.equal(session.hostAccess, null)
  assert.ok(session.boardId)
  assert.ok(session.sessionId)
  const read = (credential, gameBase = base) => app.inject({
    method: 'GET', url: gameBase + '/session', headers: {cookie: credential.split(';')[0]},
  })
  assert.deepEqual((await read(cookie)).json(), session)
  assert.deepEqual((await list()).json(), initial.json())
  const upgraded = await db.selectFrom('teams').select(['pin_hash', 'pin_ciphertext']).where('id', '=', guestId).executeTakeFirstOrThrow()
  assert.equal(upgraded.pin_hash, null)
  assert.ok(upgraded.pin_ciphertext)
  const reveal = (member, gameBase = base) => app.inject({
    method: 'POST', url: gameBase + '/teams/' + guestId + '/reveal-pin',
    headers: {cookie: member.headers['set-cookie'].split(';')[0]}, payload: {sessionId: member.json().sessionId},
  })
  // Simulate a member restored from before guest PIN encryption.
  await db.updateTable('teams').set({pin_hash: legacy.pin_hash, pin_ciphertext: null}).where('id', '=', guestId).execute()
  const unavailable = await reveal(first)
  assert.equal(unavailable.statusCode, 409)
  assert.equal(unavailable.json().code, 'pin_unavailable')
  const second = await join(guestId, guestPin)
  assert.ok((await reveal(first)).json().pin === guestPin)
  const encrypted = await db.selectFrom('teams').select('pin_ciphertext').where('id', '=', guestId).executeTakeFirstOrThrow()
  assert.equal(second.json().boardId, session.boardId)
  assert.notEqual(second.json().sessionId, session.sessionId)
  assert.deepEqual((await read(cookie)).json(), session)
  const otherBase = '/api/games/' + otherGame.id
  assert.equal((await read(cookie, otherBase)).statusCode, 401)
  assert.equal((await reveal(first, otherBase)).statusCode, 401)
  assert.equal((await join(guestId, guestPin, otherBase)).statusCode, 401)
  assert.equal((await join(fixtureId(2), settings('services.env').HOST_PIN)).json().team.displayName, 'Birthday Crew')

  await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', session.sessionId).execute()
  assert.equal((await read(cookie)).json().code, 'session_expired')
  await db.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', second.json().sessionId).execute()
  assert.equal((await read(second.headers['set-cookie'])).statusCode, 401)
  for (const member of [first, second]) {
    const denied = await reveal(member)
    assert.equal(denied.statusCode, 401)
    assert.equal(denied.json().code, 'session_expired')
    assert.equal(denied.json().pin, undefined)
  }
  run('local:seed')
  const preserved = await db.selectFrom('teams').select(['pin_hash', 'pin_ciphertext']).where('id', '=', guestId).executeTakeFirstOrThrow()
  assert.ok(preserved.pin_ciphertext === encrypted.pin_ciphertext && preserved.pin_hash === null)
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
