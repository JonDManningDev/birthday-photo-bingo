import assert from 'node:assert/strict'
import {randomBytes, randomUUID} from 'node:crypto'
import {test} from 'node:test'
import sharp from 'sharp'
import {issueBoard, startGame} from '../server/src/boards/service.ts'
import {createObjectStorage} from '../server/src/storage/object-storage.ts'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {setupHostCredentials} from '../server/src/host-access/service.ts'
import {disposableProject} from './disposable-project.mts'

test('host review and participation in a prepared game', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:storage')
  const gameId = randomUUID()
  run('local:prepare', 'pipe', gameId)
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const storage = createObjectStorage({...settings('services.env'), ...settings('storage.env')})
  const app = createApp(db, storage)
  t.after(async () => { await app.close(); storage.close(); await db.destroy() })
  const base = '/api/games/' + gameId
  const password = randomBytes(24).toString('base64url')
  await setupHostCredentials(db, gameId, password)
  const pins = settings('team-pins-' + gameId + '.env')
  const {teams} = (await app.inject({url: base + '/teams'})).json()
  const [crew, guests] = teams
  async function join(team = crew, pin = pins.BIRTHDAY_CREW_PIN) {
    const result = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/join', payload: {pin}})
    assert.equal(result.statusCode, 200)
    return {cookie: result.headers['set-cookie'].split(';')[0], session: result.json()}
  }
  async function signIn({cookie}) {
    const result = await app.inject({method: 'POST', url: base + '/host/session', headers: {cookie}, payload: {password}})
    assert.equal(result.statusCode, 200)
    return cookie + '; ' + result.headers['set-cookie'].split(';')[0]
  }
  const review = (cookie, etag) => app.inject({url: base + '/host/readiness',
    headers: {cookie, ...(etag && {'if-none-match': etag})}})
  const first = await join()
  const host = await signIn(first)
  const ready = await review(host)
  assert.equal(ready.statusCode, 200)
  assert.deepEqual(ready.json(), {
    sessionId: first.session.sessionId, phase: 'before_start', hostTeamCompetes: true,
    teams: [
      {id: crew.id, displayName: 'Birthday Crew', isHostTeam: true, hasPin: true, competes: true},
      {id: guests.id, displayName: 'Party Guests', isHostTeam: false, hasPin: true, competes: true},
    ],
    competitorCount: 2, challengeCount: 16, requiredCount: 1, targetSize: 16, blockers: [],
  })
  assert.equal((await review(host, ready.headers.etag)).statusCode, 304)
  assert.equal((await review(first.cookie, ready.headers.etag)).statusCode, 403)

  const save = (cookie, hostTeamCompetes, extra = {}) => app.inject({method: 'PUT', url: base + '/host/participation',
    headers: {cookie}, payload: {hostTeamCompetes, ...extra}})
  const second = await signIn(await join())
  const guest = await join(guests, pins.PARTY_GUESTS_PIN)
  await t.test('only signed-in hosts can save and see the shared participation choice', async () => {
    assert.equal((await review(guest.cookie, '*')).statusCode, 403)
    for (const denied of [guest.cookie, first.cookie]) assert.equal((await save(denied, false)).statusCode, 403)
    assert.equal((await save(host, 'false')).statusCode, 400)
    assert.equal((await save(host, false, {isHostTeam: false})).statusCode, 400)
    const saved = await save(second, false)
    assert.equal(saved.statusCode, 200)
    assert.equal(saved.json().hostTeamCompetes, false)
    assert.equal(saved.json().competitorCount, 1)
    run('local:prepare', 'pipe', gameId)
    const next = await review(host, ready.headers.etag)
    assert.equal(next.statusCode, 200)
    assert.deepEqual(next.json(), {...ready.json(), competitorCount: 1, hostTeamCompetes: false,
      teams: [{...ready.json().teams[0], competes: false}, ready.json().teams[1]]})
    assert.equal((await save(host, true)).json().competitorCount, 2)
    assert.equal((await review(second)).json().hostTeamCompetes, true)
  })

  await t.test('incomplete preparation identifies what must be repaired before Start', async () => {
    const guestPin = await db.selectFrom('teams').select('pin_hash').where('id', '=', guests.id).executeTakeFirstOrThrow()
    await db.updateTable('teams').set({pin_hash: null}).where('id', '=', guests.id).execute()
    assert.deepEqual((await review(host)).json().blockers, ['missing_pin'])
    await db.updateTable('teams').set(guestPin).where('id', '=', guests.id).execute()
    const copy = await db.selectFrom('game_challenges').where('game_id', '=', gameId).selectAll().execute()
    await db.deleteFrom('game_challenge_categories').where('game_challenge_id', 'in', copy.map(c => c.id)).execute()
    await db.deleteFrom('game_challenges').where('game_id', '=', gameId).execute()
    assert.deepEqual((await review(host)).json().blockers, ['empty_pool'])
    await db.insertInto('game_challenges').values(copy.slice(0, 3)).execute()
    assert.deepEqual((await review(host)).json().blockers, [])
    await db.insertInto('game_challenges').values(copy.slice(3)).execute()
  })

  const dashboard = (cookie, tag) => app.inject({url: base + '/host/dashboard',
    headers: {cookie, ...(tag && {'if-none-match': tag})}})
  await t.test('Host only keeps team access without boards, uploads or a rank, even after host sign-out', async () => {
    assert.equal((await save(host, false)).statusCode, 200)
    await assert.rejects(issueBoard(db, crew.id, Math.random, 'setup'), {message: 'no result'})
    const boardId = await issueBoard(db, guests.id, Math.random, 'setup')
    assert.deepEqual((await review(host)).json().blockers, ['existing_boards'])
    await startGame(db, gameId)
    await assert.rejects(issueBoard(db, crew.id), {message: 'no result'})
    const stale = await save(second, true)
    assert.equal(stale.statusCode, 409)
    assert.equal(stale.json().code, 'already_started')
    const status = (await review(second)).json()
    assert.equal(status.phase, 'playing')
    assert.equal(status.hostTeamCompetes, false)
    const board = await app.inject({url: base + '/boards/' + boardId, headers: {cookie: guest.cookie}})
    assert.equal(board.statusCode, 200)
    assert.equal(board.json().spaces.length, 16)
    const overview = await dashboard(host)
    assert.equal(overview.statusCode, 200)
    assert.match(overview.headers['cache-control'], /private, no-store/)
    assert.equal(overview.json().phase, 'playing')
    assert.deepEqual(overview.json().standings, [
      {id: guests.id, displayName: 'Party Guests', bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 1},
    ])
    assert.ok(overview.headers.etag)
    assert.equal((await dashboard(host, overview.headers.etag)).statusCode, 304)
    assert.equal((await dashboard(second, overview.headers.etag)).statusCode, 200)
    for (const denied of [guest.cookie, first.cookie]) {
      assert.equal((await dashboard(denied, overview.headers.etag)).statusCode, 403)
    }
    const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: host}})
    assert.equal(signedOut.statusCode, 200)
    assert.equal(signedOut.json().boardId, null)
    assert.equal(signedOut.json().team.isHostTeam, true)
    assert.equal((await review(host, '*')).statusCode, 403)
    assert.equal((await dashboard(host, '*')).statusCode, 403)
    const upload = await app.inject({method: 'PUT', url: base + '/photo-upload-attempts/' + randomUUID(),
      headers: {cookie: host}, payload: {boardSpaceId: board.json().spaces[0].id}})
    assert.equal(upload.statusCode, 403)
    const standings = (await app.inject({url: base + '/leaderboard', headers: {cookie: host}})).json().standings
    assert.deepEqual(standings, [{id: guests.id, displayName: 'Party Guests', bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 1}])
    await signIn(first)
    assert.equal((await join(guests, pins.PARTY_GUESTS_PIN)).session.boardId, boardId)
  })

  await t.test('dashboard distinguishes outstanding attempts, completed spaces and accepted photos awaiting previews', async () => {
    const before = await dashboard(second)
    const empty = {accepted: 0, outstanding: 0, processing: 0, failed: 0, late: 0}
    assert.deepEqual(before.json().teams, [
      {id: crew.id, displayName: 'Birthday Crew', joined: true, competes: false, counts: empty, attention: []},
      {id: guests.id, displayName: 'Party Guests', joined: true, competes: true, counts: empty, attention: []},
    ])
    const headers = {cookie: guest.cookie}
    const {boardId} = (await app.inject({url: base + '/session', headers})).json()
    const [space] = (await app.inject({url: base + '/boards/' + boardId, headers})).json().spaces
    const begin = async () => {
      const url = base + '/photo-upload-attempts/' + randomUUID()
      const result = await app.inject({method: 'PUT', url, headers, payload: {boardSpaceId: space.id}})
      assert.equal(result.statusCode, 200)
      return {url, uploadUrl: result.json().uploadUrl}
    }
    await begin()
    const attempt = await begin()
    const pending = await dashboard(second, before.headers.etag)
    assert.deepEqual(pending.json().counts, {...empty, outstanding: 2})
    const png = await sharp({create: {width: 12, height: 12, channels: 3, background: 'red'}}).png().toBuffer()
    assert.ok((await fetch(attempt.uploadUrl, {method: 'PUT', body: png})).ok)
    assert.equal((await app.inject({method: 'POST', url: attempt.url + '/accept', headers})).statusCode, 200)
    const accepted = (await dashboard(second, pending.headers.etag)).json()
    assert.deepEqual(accepted.counts, {...empty, accepted: 1, processing: 1})
    assert.deepEqual(accepted.teams[1].counts, accepted.counts)
    assert.deepEqual(accepted.teams[1].attention, [{challenge: space.challenge.title, status: 'processing'}])
  })
})
