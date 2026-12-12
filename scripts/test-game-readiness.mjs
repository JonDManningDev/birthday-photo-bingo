import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import sharp from 'sharp'
import {sql} from 'kysely'
import {waitForBlockedRequest} from './wait-for-blocked-request.mjs'
import {issueBoard} from '../server/src/boards/service.ts'
import {createObjectStorage} from '../server/src/storage/object-storage.ts'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

async function openLobby(t) {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:party')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  const app = createApp(db, undefined, undefined, env)
  t.after(async () => { await app.close(); await db.destroy() })
  const {id: gameId} = (await app.inject({url: '/api/games/current'})).json()
  const base = '/api/games/' + gameId
  const host = await app.inject({method: 'POST', url: base + '/host/claim', payload: {displayName: 'Family', pin: env.HOST_PIN}})
  assert.equal(host.statusCode, 200)
  const headers = {cookie: host.cookies.map(c => c.name + '=' + c.value).join('; ')}
  const read = async (path, device = headers) => {
    const response = await app.inject({url: base + path, headers: device})
    assert.equal(response.statusCode, 200)
    return response.json()
  }
  return {db, app, gameId, base, headers, read, hostSessionId: host.json().hostAccess.hostSessionId,
    migrationUrl: env.MIGRATION_DATABASE_URL}
}

test('Host and play includes a guest team created after review just before Start', async t => {
  const {db, app, gameId, base, headers, read, hostSessionId} = await openLobby(t)
  const review = await read('/host/readiness')
  assert.equal(review.hostTeamCompetes, true)
  assert.deepEqual(review.teams.map(team => team.displayName), ['Family'])
  assert.deepEqual(review.blockers, [])
  let creating, starting
  await db.transaction().execute(async tx => {
    await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
    creating = app.inject({method: 'POST', url: base + '/teams',
      payload: {displayName: 'Cousins', pin: '0456', confirmPin: '0456'}}).then(reply => reply)
    await waitForBlockedRequest(tx)
    starting = app.inject({method: 'POST', url: base + '/host/start', headers,
      payload: {hostTeamCompetes: review.hostTeamCompetes}}).then(reply => reply)
    await waitForBlockedRequest(tx, 2)
  })
  const guest = await creating
  assert.equal(guest.statusCode, 200)
  assert.equal(guest.json().game.phase, 'before_start')
  const start = await starting
  assert.equal(start.statusCode, 200)
  const {entries} = await read('/host/log')
  assert.deepEqual(entries.map(e => e.type), ['opening', 'opening', 'start'])
  assert.equal(entries[2].hostSessionId, hostSessionId)
  assert.ok(entries.every(e => e.occurredAt === start.json().startedAt))
  assert.deepEqual(entries.slice(0, 2).map(e => e.team).sort(), ['Cousins', 'Family'])
  for (const device of [headers, {cookie: guest.headers['set-cookie'].split(';')[0]}]) {
    const {boardId} = await read('/session', device)
    const board = await read('/boards/' + boardId, device)
    assert.equal(board.spaces.length, 16)
    assert.equal(board.score.totalPoints, 0)
  }
})

test('Host only starts and ends the current game before any guest teams arrive', async t => {
  const {app, base, headers, read, hostSessionId} = await openLobby(t)
  const payload = {hostTeamCompetes: false}
  const saved = await app.inject({method: 'PUT', url: base + '/host/participation', headers, payload})
  assert.equal(saved.statusCode, 200)
  assert.equal(saved.json().competitorCount, 0)
  assert.deepEqual(saved.json().blockers, [])
  const start = () => app.inject({method: 'POST', url: base + '/host/start', headers, payload})
  await start() // Discard the first reply as if it never reached the host.
  const {phase, startedAt} = await read('/phase')
  assert.equal(phase, 'playing')
  assert.equal((await read('/teams', {})).canCreateTeam, true)
  assert.ok(Date.parse(startedAt))
  const retry = await start()
  assert.equal(retry.statusCode, 200)
  assert.equal(retry.json().startedAt, startedAt)
  assert.equal((await read('/session')).boardId, null)
  assert.deepEqual((await read('/host/log')).entries, [
    {id: 'start', type: 'start', occurredAt: startedAt, hostSessionId},
  ])
  const dashboard = await read('/host/dashboard')
  assert.deepEqual(dashboard.standings, [])
  assert.deepEqual(dashboard.counts, {accepted: 0, outstanding: 0, processing: 0, failed: 0, late: 0})
  assert.deepEqual(dashboard.teams.map(team => [team.displayName, team.competes]), [['Family', false]])
  assert.deepEqual((await read('/leaderboard')).standings, [])
  const end = await app.inject({method: 'POST', url: base + '/host/end', headers})
  assert.equal(end.statusCode, 200)
  assert.deepEqual((await read('/leaderboard')).standings, [])
  assert.deepEqual((await read('/host/log')).entries.map(event => event.type), ['end', 'start'])
})

test('Start followed by a competing creation issues one walk-in board and evaluation', async t => {
  const {db, app, gameId, base, headers, read} = await openLobby(t)
  const payload = {hostTeamCompetes: false}
  assert.equal((await app.inject({method: 'PUT', url: base + '/host/participation', headers, payload})).statusCode, 200)
  const start = () => app.inject({method: 'POST', url: base + '/host/start', headers, payload})
  const create = (displayName, device) => app.inject({method: 'POST', url: base + '/teams', headers: device,
    payload: {displayName, pin: '0543', confirmPin: '0543'}})
  let starting, creating
  await db.transaction().execute(async tx => {
    await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
    starting = start().then(reply => reply)
    await waitForBlockedRequest(tx)
    creating = create('Friends').then(reply => reply)
    await waitForBlockedRequest(tx, 2)
  })
  assert.equal((await starting).statusCode, 200)
  const guest = await creating
  assert.equal(guest.statusCode, 200)
  const {game, boardId, team} = guest.json()
  assert.equal(game.phase, 'playing')
  assert.ok(boardId)
  const device = {cookie: guest.headers['set-cookie'].split(';')[0]}
  assert.deepEqual(await read('/session', device), guest.json())
  const board = await read('/boards/' + boardId, device)
  assert.equal(board.spaces.length, 16)
  assert.equal(board.score.totalPoints, 0)
  assert.equal((await create('Friends', device)).json().code, 'already_joined')
  assert.equal((await create('Friends')).json().code, 'name_taken')
  assert.equal((await start()).statusCode, 200)
  const joined = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/join', payload: {pin: '0543'}})
  assert.equal(joined.json().boardId, boardId)
  assert.deepEqual((await read('/host/log')).entries.map(e => [e.type, e.team, e.score?.pointsEarned]), [
    ['walk_in', 'Friends', 0], ['start', undefined, undefined],
  ])
})

test('walk-ins earn only open milestones and creation closes in order with End', async t => {
  const {db, app, gameId, base, headers, read, migrationUrl} = await openLobby(t)
  // One remaining challenge means seven or eight starting bingos, depending on its position.
  const removed = db.selectFrom('game_challenges').where('game_id', '=', gameId).where('is_required', '=', false).select('id')
  await db.deleteFrom('game_challenge_categories').where('game_challenge_id', 'in', removed).execute()
  await db.deleteFrom('game_challenges').where('game_id', '=', gameId).where('is_required', '=', false).execute()
  const payload = {hostTeamCompetes: false}
  assert.equal((await app.inject({method: 'PUT', url: base + '/host/participation', headers, payload})).statusCode, 200)
  assert.equal((await app.inject({method: 'POST', url: base + '/host/start', headers, payload})).statusCode, 200)
  const create = displayName => app.inject({method: 'POST', url: base + '/teams',
    payload: {displayName, pin: '0456', confirmPin: '0456'}})
  const admin = connectDatabase(migrationUrl)
  try {
    await sql`alter table team_sessions add constraint reject_membership check (false) not valid`.execute(admin)
    const failed = await create('First')
    assert.equal(failed.statusCode, 503)
    assert.equal(failed.headers['set-cookie'], undefined)
    assert.deepEqual((await read('/teams')).teams.map(team => team.displayName), ['Family'])
    assert.deepEqual((await read('/host/log')).entries.map(e => e.type), ['start'])
    assert.deepEqual(await db.selectFrom('boards').select('id').execute(), [])
    await sql`alter table team_sessions drop constraint reject_membership`.execute(admin)
  } finally {
    await admin.destroy()
  }

  const first = await create('First')
  assert.equal(first.statusCode, 200)
  const device = {cookie: first.headers['set-cookie'].split(';')[0]}
  const board = await read('/boards/' + first.json().boardId, device)
  assert.deepEqual(board.spaces.flatMap(s => s.challenge?.title.en ?? []), ['Camera crew'])
  const {bingoCount} = board.score
  assert.ok([7, 8].includes(bingoCount))
  assert.deepEqual(board.openingScore, {bingoCount, bonusPoints: bingoCount})

  let arriving, ending, late
  await db.transaction().execute(async tx => {
    await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
    arriving = create('Second').then(reply => reply)
    await waitForBlockedRequest(tx)
    ending = app.inject({method: 'POST', url: base + '/host/end', headers}).then(reply => reply)
    await waitForBlockedRequest(tx, 2)
    late = create('Too late').then(reply => reply)
    await waitForBlockedRequest(tx, 3)
  })
  const [second, end, rejected] = await Promise.all([arriving, ending, late])
  assert.equal(second.statusCode, 200)
  assert.equal(second.json().game.phase, 'playing')
  assert.ok(second.json().boardId)
  assert.equal(end.statusCode, 200)
  assert.equal(rejected.statusCode, 409)
  assert.equal(rejected.json().code, 'creation_closed')
  assert.equal(rejected.headers['set-cookie'], undefined)
  const lobby = await read('/teams', {})
  assert.equal(lobby.canCreateTeam, false)
  assert.deepEqual(lobby.teams.map(team => team.displayName), ['Family', 'First', 'Second'])
  const {entries} = await read('/host/log')
  assert.deepEqual(entries.map(e => e.type), ['end', 'walk_in', 'walk_in', 'start'])
  const milestones = [1, 2, 3, 4, 5, 6, 7, 8]
  assert.deepEqual(entries[2].score.milestones, milestones.slice(0, bingoCount))
  assert.deepEqual(entries[1].score.milestones, milestones.slice(bingoCount, entries[1].score.lineKeys.length))
  const {standings} = await read('/leaderboard', device)
  assert.deepEqual((await read('/host/dashboard')).standings, standings)
  assert.deepEqual(standings.map(s => s.displayName), ['First', 'Second'])
  assert.equal(standings[0].totalPoints, 2 * bingoCount)
  assert.equal(standings[1].totalPoints, entries[1].score.pointsEarned)
})

test('host review and participation in a prepared game', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:storage')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const storage = createObjectStorage({...settings('services.env'), ...settings('storage.env')})
  const app = createApp(db, storage, undefined, settings('services.env'))
  t.after(async () => { await app.close(); storage.close(); await db.destroy() })
  const prepare = () => prepareGame(run, settings, app)
  const {base, gameId, crew, guests, first, host, second, guest, pins, review, signIn, join, start, save, end} = await prepare()
  const ready = await review(host)
  assert.equal(ready.statusCode, 200)
  assert.deepEqual(ready.json(), {
    hostSessionId: (await app.inject({url: base + '/session', headers: {cookie: host}})).json().hostAccess.hostSessionId,
    sessionId: first.session.sessionId, phase: 'before_start', hostTeamCompetes: true,
    teams: [
      {id: crew.id, displayName: 'Birthday Crew', isHostTeam: true, hasPin: false, competes: true},
      {id: guests.id, displayName: 'Party Guests', isHostTeam: false, hasPin: true, competes: true},
    ],
    competitorCount: 2, challengeCount: 16, requiredCount: 1, targetSize: 16, blockers: [],
  })
  assert.equal((await review(host, ready.headers.etag)).statusCode, 304)
  assert.equal((await review(first.cookie, ready.headers.etag)).statusCode, 403)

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
    const guestPin = await db.selectFrom('teams').select(['pin_hash', 'pin_ciphertext']).where('id', '=', guests.id).executeTakeFirstOrThrow()
    await db.updateTable('teams').set({pin_hash: null, pin_ciphertext: null}).where('id', '=', guests.id).execute()
    assert.deepEqual((await review(host)).json().blockers, ['missing_pin'])
    await db.updateTable('teams').set(guestPin).where('id', '=', guests.id).execute()
    const copy = await db.selectFrom('game_challenges').where('game_id', '=', gameId).selectAll().execute()
    await db.deleteFrom('game_challenge_categories').where('game_challenge_id', 'in', copy.map(c => c.id)).execute()
    await db.deleteFrom('game_challenges').where('game_id', '=', gameId).execute()
    assert.deepEqual((await review(host)).json().blockers, ['empty_pool'])
    assert.equal((await start(host, true)).json().code, 'not_ready')
    await db.insertInto('game_challenges').values(copy.slice(0, 3)).execute()
    assert.deepEqual((await review(host)).json().blockers, [])
    await db.insertInto('game_challenges').values(copy.slice(3)).execute()
  })

  await t.test('a host revoked while Start waits for the game lock cannot issue boards', async () => {
    const revoked = (await join()).controls
    let pending
    await db.transaction().execute(async tx => {
      await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
      pending = start(revoked, true).then(reply => reply)
      await waitForBlockedRequest(tx)
      const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: revoked}})
      assert.equal(signedOut.statusCode, 200)
    })
    assert.equal((await pending).statusCode, 403)
    assert.deepEqual((await review(host)).json(), ready.json())
  })

  await t.test('an interrupted seed blocks a live Start', async () => {
    const partial = await prepare()
    await issueBoard(db, partial.guests.id, Math.random, 'setup')
    assert.deepEqual((await partial.review(partial.host)).json().blockers, ['existing_boards'])
    assert.equal((await partial.start(partial.host, true)).json().code, 'not_ready')
  })

  const dashboard = (cookie, tag) => app.inject({url: base + '/host/dashboard',
    headers: {cookie, ...(tag && {'if-none-match': tag})}})
  await t.test('only a signed-in host can End a game and only after Start', async () => {
    const early = await end(host)
    assert.equal(early.statusCode, 409)
    assert.equal(early.json().code, 'before_start')
    for (const cookie of [guest.cookie, first.cookie]) assert.equal((await end(cookie)).statusCode, 403)
    assert.equal((await end(host, {endedAt: null})).statusCode, 400)
    assert.equal((await review(host)).json().phase, 'before_start')
  })

  await t.test('Host only keeps team access without boards, uploads or a rank, even after host sign-out', async () => {
    // Hold the game lock until the participation edit from the other phone is queued ahead of Start.
    let editing, launching
    await db.transaction().execute(async tx => {
      await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
      editing = save(host, false).then(reply => reply)
      await waitForBlockedRequest(tx)
      launching = start(second, true).then(reply => reply)
    })
    assert.equal((await editing).statusCode, 200)
    await assert.rejects(issueBoard(db, crew.id, Math.random, 'setup'), {message: 'no result'})
    for (const cookie of [first.cookie, guest.cookie]) assert.equal((await start(cookie, false)).statusCode, 403)
    assert.equal((await start(host, false, {hostSessionId: randomUUID()})).statusCode, 400)
    const staleReview = await launching
    assert.equal(staleReview.statusCode, 409)
    assert.equal(staleReview.json().code, 'participation_changed')
    const launched = await start(host, false)
    assert.equal(launched.statusCode, 200)
    const {startedAt, sessionId} = launched.json()
    assert.equal(sessionId, first.session.sessionId)
    const restored = (await app.inject({url: base + '/session', headers: {cookie: guest.cookie}})).json()
    assert.equal(restored.sessionId, guest.session.sessionId)
    const boardId = restored.boardId
    await assert.rejects(issueBoard(db, crew.id), {message: 'no result'})
    const stale = await save(second, true)
    assert.equal(stale.statusCode, 409)
    assert.equal(stale.json().code, 'already_started')
    const status = (await review(second)).json()
    assert.equal(status.phase, 'playing')
    assert.equal(status.hostTeamCompetes, false)
    const board = await app.inject({url: base + '/boards/' + boardId, headers: {cookie: guest.cookie}})
    assert.equal(board.statusCode, 200)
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
    const titles = board.json().spaces.map(space => space.challenge.title.en)
    assert.equal(new Set(titles).size, 16)
    assert.ok(titles.includes('Camera crew'))
    const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: host}})
    assert.equal(signedOut.statusCode, 200)
    assert.equal(signedOut.json().boardId, null)
    assert.equal(signedOut.json().team.isHostTeam, true)
    assert.equal((await review(host, '*')).statusCode, 403)
    assert.equal((await dashboard(host, '*')).statusCode, 403)
    const {entries} = (await app.inject({url: base + '/host/log', headers: {cookie: second}})).json()
    assert.deepEqual(entries.map(e => [e.type, e.team, e.occurredAt, e.score?.pointsEarned]), [
      ['opening', 'Party Guests', startedAt, 0], ['start', undefined, startedAt, undefined],
    ])
    assert.ok(entries[1].hostSessionId)
    assert.equal((await start(second, false)).json().startedAt, startedAt)
    assert.deepEqual((await app.inject({url: base + '/host/log', headers: {cookie: second}})).json().entries, entries)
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
    const jpeg = await sharp({create: {width: 12, height: 12, channels: 3, background: 'red'}}).jpeg().toBuffer()
    assert.ok((await fetch(attempt.uploadUrl, {method: 'PUT', body: jpeg, headers: {'content-type': 'image/jpeg'}})).ok)
    assert.equal((await app.inject({method: 'POST', url: attempt.url + '/accept', headers})).statusCode, 200)
    const accepted = (await dashboard(second, pending.headers.etag)).json()
    assert.deepEqual(accepted.counts, {...empty, accepted: 1, processing: 1})
    assert.deepEqual(accepted.teams[1].counts, accepted.counts)
    assert.deepEqual(accepted.teams[1].attention, [{challenge: space.challenge.title, status: 'processing'}])
  })

  await t.test('a host revoked while End waits for the game lock cannot stop scoring', async () => {
    const revoked = (await join()).controls
    let pending
    await db.transaction().execute(async tx => {
      await tx.selectFrom('games').where('id', '=', gameId).select('id').forUpdate().execute()
      pending = end(revoked).then(reply => reply)
      await waitForBlockedRequest(tx)
      const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: revoked}})
      assert.equal(signedOut.statusCode, 200)
    })
    assert.equal((await pending).statusCode, 403)
    assert.equal((await dashboard(second)).json().phase, 'playing')
  })

  for (const photoFirst of [true, false]) {
    await t.test('two hosts confirm one End ' + (photoFirst ? 'after' : 'before') + ' a bingo photo is accepted', async () => {
      const game = await prepare()
      const {startedAt} = (await game.start(game.host, true)).json()
      const read = async (path, cookie = game.guest.cookie) => {
        const result = await app.inject({url: game.base + path, headers: {cookie}})
        assert.equal(result.statusCode, 200)
        return result.json()
      }
      const boardPath = '/boards/' + (await read('/session')).boardId
      const {spaces} = await read(boardPath)
      const jpeg = await sharp({create: {width: 12, height: 12, channels: 3, background: 'blue'}}).jpeg().toBuffer()
      async function stage(space) {
        const url = game.base + '/photo-upload-attempts/' + randomUUID()
        const headers = {cookie: game.guest.cookie}
        const attempt = await app.inject({method: 'PUT', url, headers, payload: {boardSpaceId: space.id}})
        assert.ok((await fetch(attempt.json().uploadUrl, {method: 'PUT', body: jpeg, headers: {'content-type': 'image/jpeg'}})).ok)
        return async () => {
          const result = await app.inject({method: 'POST', url: url + '/accept', headers})
          assert.equal(result.statusCode, 200)
          return result.json()
        }
      }
      for (const space of spaces.slice(0, 3)) await (await stage(space))()
      const accept = await stage(spaces[3])
      const before = await read('/host/dashboard', game.host)
      assert.deepEqual(before.counts, {accepted: 3, outstanding: 1, processing: 3, failed: 0, late: 0})

      let accepting, ending, duplicate
      await db.transaction().execute(async tx => {
        await tx.selectFrom('games').where('id', '=', game.gameId).select('id').forUpdate().execute()
        if (photoFirst) {
          accepting = accept()
          await waitForBlockedRequest(tx)
        }
        ending = game.end(game.host).then(reply => reply)
        await waitForBlockedRequest(tx, photoFirst ? 2 : 1)
        if (!photoFirst) accepting = accept()
        duplicate = game.end(game.second).then(reply => reply)
        await waitForBlockedRequest(tx, 3)
      })
      const [photo, firstEnd, secondEnd] = await Promise.all([accepting, ending, duplicate])
      assert.equal(firstEnd.statusCode, 200)
      assert.equal(secondEnd.statusCode, 200)
      const {endedAt} = firstEnd.json()
      assert.deepEqual(firstEnd.json(), {sessionId: game.first.session.sessionId, hostSessionId: before.hostSessionId, endedAt})
      assert.equal(secondEnd.json().endedAt, endedAt)
      assert.deepEqual((await game.end(game.host)).json(), firstEnd.json())
      assert.equal((await game.start(game.second, true)).json().startedAt, startedAt)
      assert.deepEqual(await read('/phase'), {phase: 'ended', startedAt, endedAt})
      assert.deepEqual(await accept(), photo)
      assert.equal(photo.isScoringEligible, photoFirst)
      if (photoFirst) {
        assert.ok(Date.parse(photo.acceptedAt) <= Date.parse(endedAt))
        assert.equal(photo.score.pointsEarned, 2)
      } else {
        assert.ok(Date.parse(photo.acceptedAt) >= Date.parse(endedAt))
        assert.equal(photo.score, null)
      }
      const board = await read(boardPath)
      assert.equal(board.spaces[3].currentPhotoVersionId, photo.photoVersionId)
      assert.equal(board.spaces[3].isScoringEligible, photoFirst)
      assert.equal(board.score.totalPoints, photoFirst ? 2 : 0)
      const after = await read('/host/dashboard', game.second)
      assert.equal(after.phase, 'ended')
      assert.deepEqual(after.counts, {accepted: 4, outstanding: 0, processing: 4, failed: 0, late: photoFirst ? 0 : 1})
      assert.deepEqual(after.standings, (await read('/leaderboard')).standings)
      if (!photoFirst) assert.deepEqual(after.standings, before.standings)
      const {entries} = await read('/host/log', game.second)
      const actor = entries.find(entry => entry.type === 'start').hostSessionId
      assert.ok(actor)
      assert.deepEqual(entries.filter(entry => entry.type === 'end'),
        [{id: 'end', type: 'end', occurredAt: endedAt, hostSessionId: actor}])
    })
  }

  await t.test('a failed second board rolls back Start, then both hosts confirm one set of tied openings', async () => {
    const game = await prepare()
    const read = async (cookie, path) => {
      const result = await app.inject({url: game.base + path, headers: {cookie}})
      assert.equal(result.statusCode, 200)
      return result.json()
    }
    const log = async () => (await read(game.host, '/host/log')).entries
    const board = async cookie => read(cookie, '/boards/' + (await read(cookie, '/session')).boardId)
    // Leave one required challenge. Every layout has at least seven bingos.
    const removed = db.selectFrom('game_challenges').where('game_id', '=', game.gameId).where('is_required', '=', false).select('id')
    await db.deleteFrom('game_challenge_categories').where('game_challenge_id', 'in', removed).execute()
    await db.deleteFrom('game_challenges').where('id', 'in', removed).execute()
    const owner = connectDatabase(settings('services.env').MIGRATION_DATABASE_URL)
    try {
      await owner.schema.alterTable('boards').addCheckConstraint('fail_guest_draw',
        sql`team_id <> ${sql.lit(game.guests.id)}`).execute()
      const failed = await game.start(game.host, true)
      assert.equal(failed.statusCode, 503)
      assert.deepEqual(await log(), [])
      for (const cookie of [game.host, game.guest.cookie]) {
        const waiting = await read(cookie, '/session')
        assert.equal(waiting.game.phase, 'before_start')
        assert.equal(waiting.boardId, null)
      }
      assert.deepEqual((await game.review(game.host)).json().blockers, [])
      await owner.schema.alterTable('boards').dropConstraint('fail_guest_draw').execute()
    } finally {
      await owner.destroy()
    }

    const replies = await Promise.all([game.start(game.host, true), game.start(game.second, true)])
    const startedAt = replies[0].json().startedAt
    for (const reply of replies) {
      assert.equal(reply.statusCode, 200)
      assert.equal(reply.json().startedAt, startedAt)
    }
    const entries = await log()
    assert.deepEqual(entries.map(entry => entry.type), ['opening', 'opening', 'start'])
    assert.ok(entries[2].hostSessionId)
    assert.ok(entries.every(entry => entry.occurredAt === startedAt))
    const phones = [game.host, game.guest.cookie]
    const boards = await Promise.all(phones.map(board))
    const teammate = await board(game.second)
    assert.notEqual(teammate.sessionId, boards[0].sessionId)
    assert.deepEqual(teammate, {...boards[0], sessionId: teammate.sessionId})
    for (const [index, team] of [game.crew, game.guests].entries()) {
      const {spaces, score} = boards[index]
      assert.equal(spaces.length, 16)
      assert.deepEqual(spaces.filter(s => s.challenge).map(s => s.challenge.title.en), ['Camera crew'])
      assert.ok([7, 8].includes(score.bingoCount))
      assert.equal(score.bonusPoints, score.bingoCount)
      assert.deepEqual(entries.find(entry => entry.team === team.displayName).score.milestones,
        score.bingoCount === 7 ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6, 7, 8])
    }
    assert.equal((await game.start(game.second, true)).json().startedAt, startedAt)
    assert.deepEqual(await log(), entries)
    assert.deepEqual(await Promise.all(phones.map(board)), boards)
  })
})

async function prepareGame(run, settings, app) {
  const gameId = randomUUID()
  run('local:prepare', 'pipe', gameId)
  const base = '/api/games/' + gameId
  const hostPin = settings('services.env').HOST_PIN
  const pins = settings('team-pins-' + gameId + '.env')
  const {teams} = (await app.inject({url: base + '/teams'})).json()
  const [crew, guests] = teams
  async function join(team = crew, pin = hostPin) {
    const result = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/join', payload: {pin}})
    assert.equal(result.statusCode, 200)
    const cookies = result.cookies.map(c => c.name + '=' + c.value)
    return {cookie: cookies[0], controls: cookies.join('; '), session: result.json()}
  }
  async function signIn({cookie}) {
    const result = await app.inject({method: 'POST', url: base + '/host/session', headers: {cookie}, payload: {pin: hostPin}})
    assert.equal(result.statusCode, 200)
    return cookie + '; ' + result.headers['set-cookie'].split(';')[0]
  }
  const review = (cookie, etag) => app.inject({url: base + '/host/readiness',
    headers: {cookie, ...(etag && {'if-none-match': etag})}})
  const first = await join()
  const host = first.controls
  const save = (cookie, hostTeamCompetes, extra = {}) => app.inject({method: 'PUT', url: base + '/host/participation',
    headers: {cookie}, payload: {hostTeamCompetes, ...extra}})
  const start = (cookie, hostTeamCompetes, extra = {}) => app.inject({method: 'POST', url: base + '/host/start',
    headers: {cookie}, payload: {hostTeamCompetes, ...extra}})
  const second = (await join()).controls
  const guest = await join(guests, pins.PARTY_GUESTS_PIN)
  const end = (cookie, payload) => app.inject({method: 'POST', url: base + '/host/end', headers: {cookie}, payload})
  return {base, gameId, crew, guests, first, host, second, guest, pins, review, signIn, join, start, save, end}
}
