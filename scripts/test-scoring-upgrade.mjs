import {createHash, randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Migrator} from 'kysely/migration'
import {sql} from 'kysely'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {fixtureChallenges, fixtureId, fixtureRandom} from '../server/src/database/fixture.ts'
import {drawBoardSpaces} from '../server/src/boards/service.ts'
import {hashPin} from '../server/src/team-access/pin.ts'
import {createObjectStorage} from '../server/src/storage/object-storage.ts'
import {disposableProject} from './disposable-project.mts'

test('upgrade preserves the rehearsal and replays eligible first versions in database order', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:storage')
  const env = settings('services.env')
  const owner = connectDatabase(env.MIGRATION_DATABASE_URL)
  const db = connectDatabase(env.DATABASE_URL)
  const storage = createObjectStorage({...env, ...settings('storage.env')})
  t.after(async () => { storage.close(); await db.destroy(); await owner.destroy() })
  const migrations = {}
  for (const name of ['001_game_pool', '002_boards', '003_team_sessions', '004_photo_uploads',
    '005_worker_photo_grants', '006_pending_attempts', '007_scoring_history', '008_replay_scores',
    '009_host_access', '010_host_participation', '011_photo_processing_events', '012_start_actor', '013_end_actor']) {
    migrations[name] = await import('../server/src/database/migrations/' + name + '.ts')
  }
  const old = new Migrator({db: owner, migrationTableSchema: 'bingo_migrations', provider: {getMigrations: async () => migrations}})
  const {error} = await old.migrateTo('006_pending_attempts')
  if (error) throw error

  const game = fixtureId(1)
  const otherGame = fixtureId(4)
  await db.insertInto('games').values({id: otherGame, name: 'All free', started_at: sql`now()`}).execute()
  for (const team of [fixtureId(5), fixtureId(6)]) {
    await db.insertInto('teams').values({id: team, game_id: otherGame, display_name: team, pin_hash: await hashPin('5136')}).execute()
    const {id} = await db.insertInto('boards').values({team_id: team}).returning('id').executeTakeFirstOrThrow()
    await db.insertInto('board_spaces').values(Array.from({length: 16}, (_, i) => ({board_id: id, position: i + 1}))).execute()
  }
  const guests = fixtureId(3)
  const crew = fixtureId(2)
  const pin = '0513'
  await db.insertInto('games').values({id: game, name: 'Party', started_at: sql`'2026-12-01 18:00:00.123456Z'`}).execute()
  await db.insertInto('teams').values([
    {id: guests, game_id: game, display_name: 'Party Guests', pin_hash: await hashPin(pin)},
    {id: crew, game_id: game, display_name: 'Birthday Crew', is_host_team: true},
  ]).execute()
  await db.insertInto('challenges').values(fixtureChallenges.map(c => c.library)).execute()
  await db.insertInto('game_challenges').values(fixtureChallenges.slice(0, 16).map(({library, gameChallengeId}) => {
    const {id, default_required, ...words} = library
    return {...words, id: gameChallengeId, challenge_id: id, game_id: game, is_required: default_required && id === fixtureId(201)}
  })).execute()
  for (const key of [2, 3]) {
    const board = await db.insertInto('boards').values({team_id: fixtureId(key)}).returning('id').executeTakeFirstOrThrow()
    const spaces = await drawBoardSpaces(db, game, fixtureRandom(key))
    await db.insertInto('board_spaces').values(spaces.map(space => ({...space, board_id: board.id}))).execute()
  }
  const base = '/api/games/' + game
  const {id: boardId} = await db.selectFrom('boards').select('id').where('team_id', '=', guests).executeTakeFirstOrThrow()
  const hash = token => createHash('sha256').update(token).digest('hex')
  const guestToken = randomBytes(32).toString('base64url')
  const {id: sessionId} = await db.insertInto('team_sessions').values({
    team_id: guests, token_hash: hash(guestToken), expires_at: sql`now() + interval '1 day'`,
  }).returning('id').executeTakeFirstOrThrow()
  const guestCookie = '__Host-bingo_session=' + guestToken
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWP4z8AARwgWXg4ArpMP8bh5W0YAAAAASUVORK5CYII=', 'base64')
  const plays = [7, 1, 2, 3, 16, 4, 12, 15, 7, 8]
  for (const [index, position] of plays.entries()) {
    const {id} = await db.selectFrom('board_spaces').select('id').where('board_id', '=', boardId)
      .where('position', '=', position).executeTakeFirstOrThrow()
    const attempt = fixtureId(800 + index)
    const key = 'source/' + attempt
    await storage.writeObject(key, bytes, 'image/png')
    await db.insertInto('photo_upload_attempts').values({id: attempt, board_space_id: id, team_session_id: sessionId,
      // Earlier attempts finish later within the same millisecond.
      created_at: sql`'2026-12-01 18:59:00Z'::timestamptz - ${index} * interval '1 second'`,
      staging_object_key: 'staging/' + attempt, status: 'accepted'}).execute()
    const version = fixtureId(900 + index)
    // Two photos share an instant. The last is late, and position 7 has a newer version on display.
    await db.insertInto('photo_versions').values({id: version, board_space_id: id, upload_attempt_id: attempt,
      processing_status: position === 1 ? 'failed' : 'pending',
      source_object_key: key, source_media_type: 'image/png', source_size_bytes: bytes.length, is_scoring_eligible: position !== 8,
      accepted_at: sql`'2026-12-01 19:00:00.123456Z'::timestamptz + ${index === 1 ? 0 : index} * interval '1 microsecond'`}).execute()
    await db.updateTable('board_spaces').set({current_photo_version_id: version}).where('id', '=', id).execute()
  }
  const snapshot = async () => Object.fromEntries(await Promise.all(
    ['boards', 'board_spaces', 'team_sessions', 'photo_upload_attempts', 'photo_versions']
      .map(async table => [table, await db.selectFrom(table).selectAll().orderBy('id').execute()]),
  ))
  const upgrade = await old.migrateToLatest()
  if (upgrade.error) throw upgrade.error
  const actorGame = fixtureId(20)
  await db.insertInto('games').values({id: actorGame, name: 'Past party', started_at: sql`now() - interval '1 hour'`, ended_at: sql`now()`}).execute()
  const legacyHost = await db.insertInto('teams').values({
    game_id: actorGame, display_name: 'Past host', is_host_team: true, pin_hash: await hashPin('0123'),
  }).returning('id').executeTakeFirstOrThrow()
  const memberToken = randomBytes(32).toString('base64url')
  const hostToken = randomBytes(32).toString('base64url')
  const legacyMember = await db.insertInto('team_sessions').values({
    team_id: legacyHost.id, token_hash: hash(memberToken), expires_at: sql`now() + interval '1 day'`,
  }).returning('id').executeTakeFirstOrThrow()
  const actor = await db.insertInto('host_sessions').values({
    team_session_id: legacyMember.id, token_hash: hash(hostToken), expires_at: sql`now() + interval '8 hours'`,
  }).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('host_credentials').values({
    game_id: actorGame, password_hash: 'obsolete', recovery_code_hash: 'obsolete',
  }).execute()
  await db.updateTable('games').set({started_by_host_session_id: actor.id, ended_by_host_session_id: actor.id})
    .where('id', '=', actorGame).execute()
  const before = await snapshot()
  for (const attempt of before.photo_upload_attempts) attempt.last_activity_at = null
  run('local:migrate')
  const app = createApp(db, undefined, undefined, env)
  t.after(() => app.close())
  assert.ok((await db.selectFrom('host_sessions').select('revoked_at').where('id', '=', actor.id).executeTakeFirstOrThrow()).revoked_at)
  const oldCookie = '__Host-bingo_session=' + memberToken + '; __Host-bingo_host_session=' + hostToken
  const past = '/api/games/' + actorGame
  const restored = await app.inject({url: past + '/session', headers: {cookie: oldCookie}})
  assert.equal(restored.json().sessionId, legacyMember.id)
  assert.equal(restored.json().hostAccess, null)
  assert.equal((await app.inject({url: past + '/host/log', headers: {cookie: oldCookie}})).statusCode, 403)
  assert.deepEqual(await db.selectFrom('teams').select(['pin_hash', 'pin_ciphertext']).where('id', '=', legacyHost.id)
    .executeTakeFirstOrThrow(), {pin_hash: null, pin_ciphertext: null})
  const renewed = await app.inject({method: 'POST', url: past + '/host/session', headers: {cookie: oldCookie},
    payload: {pin: env.HOST_PIN}})
  assert.equal(renewed.statusCode, 200)
  const fresh = '__Host-bingo_session=' + memberToken + '; ' + renewed.headers['set-cookie'].split(';')[0]
  const pastLog = await app.inject({url: past + '/host/log', headers: {cookie: fresh}})
  assert.deepEqual(pastLog.json().entries.map(e => [e.type, e.hostSessionId]), [['end', actor.id], ['start', actor.id]])
  const history = async () => (await sql`select e.id, team_id, sequence_number, event_type, photo_version_id,
    occurred_at = coalesce(v.accepted_at, g.started_at) as original_time
    from scoring_events e join games g on g.id = e.game_id left join photo_versions v on v.id = e.photo_version_id
    where e.game_id = ${game} order by sequence_number`.execute(db)).rows
  const events = await history()
  assert.deepEqual(events.map(e => [e.team_id, e.sequence_number, e.event_type, e.photo_version_id, e.original_time]), [
    [crew, 1, 'game_start', null, true], [guests, 2, 'game_start', null, true],
    ...Array.from({length: 8}, (_, i) => [guests, 3 + i, 'submission', fixtureId(900 + i), true]),
  ])
  assert.deepEqual(await db.selectFrom('games').select('id').where('is_current', '=', true).execute(), [])
  run('local:setup')
  const party = await db.selectFrom('games').select('id').where('is_current', '=', true).executeTakeFirstOrThrow()
  assert.ok(![game, otherGame].includes(party.id))
  const categorized = await db.selectFrom('game_challenges as c')
    .innerJoin('game_challenge_categories as a', 'a.game_challenge_id', 'c.id')
    .where('c.game_id', '=', party.id).select('c.id').distinct().execute()
  assert.equal(categorized.length, 16)
  assert.deepEqual((await app.inject({url: '/api/games/current'})).json(), party)
  run('local:prepare')
  run('local:seed')
  assert.deepEqual(await history(), events)
  assert.deepEqual(await snapshot(), before)
  for (const photo of before.photo_versions) assert.deepEqual(Buffer.from(await storage.readObject(photo.source_object_key)), bytes)
  const awards = await db.selectFrom('scoring_events as e').innerJoin('bingo_lines as b', 'b.scoring_event_id', 'e.id')
    .innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id').where('e.game_id', '=', game)
    .select(['e.photo_version_id', 'b.line_key', 'm.bingo_count']).execute()
  assert.deepEqual(awards, [{photo_version_id: fixtureId(905), line_key: 'row_1', bingo_count: 1}])
  const readBoard = async (gameId, cookie) => {
    const session = await app.inject({url: '/api/games/' + gameId + '/session', headers: {cookie}})
    assert.equal(session.statusCode, 200)
    const board = await app.inject({url: '/api/games/' + gameId + '/boards/' + session.json().boardId, headers: {cookie}})
    assert.equal(board.statusCode, 200)
    return board.json()
  }
  const partyBoard = await readBoard(game, guestCookie)
  assert.equal(partyBoard.sessionId, sessionId)
  assert.deepEqual(partyBoard.score, {lineKeys: ['row_1'], bingoCount: 1, bonusPoints: 1, totalPoints: 2})
  assert.equal(partyBoard.openingScore, undefined)
  assert.deepEqual(partyBoard.spaces[0].bingoLineKeys, ['row_1'])
  assert.deepEqual(partyBoard.spaces[7].bingoLineKeys, [])
  const host = await app.inject({method: 'POST', url: base + '/teams/' + crew + '/join',
    payload: {pin: env.HOST_PIN}})
  assert.equal(host.statusCode, 200)
  assert.ok(host.json().hostAccess.expiresAt)
  const cookie = host.cookies.map(c => c.name + '=' + c.value).join('; ')
  assert.deepEqual((await readBoard(game, cookie)).score, {lineKeys: [], bingoCount: 0, bonusPoints: 0, totalPoints: 0})
  const original = await app.inject({method: 'POST', url: base + '/host/start', headers: {cookie}, payload: {hostTeamCompetes: true}})
  assert.equal(original.statusCode, 200)
  assert.equal(original.json().startedAt, '2026-12-01T18:00:00.123Z')
  const log = await app.inject({url: base + '/host/log', headers: {cookie}})
  assert.equal(log.statusCode, 200)
  assert.deepEqual(log.json().entries.slice(0, 8).map(entry => entry.photoVersionId),
    [909, 908, 907, 906, 905, 904, 903, 902].map(fixtureId))
  const oldPhoto = log.json().entries.filter(e => e.photoVersionId === fixtureId(901))
  assert.deepEqual(oldPhoto.map(e => [e.type, e.processingStatus]), [['submission', 'failed']])
  assert.deepEqual(log.json().entries.filter(entry => entry.type === 'start'), [
    {id: 'start', type: 'start', occurredAt: '2026-12-01T18:00:00.123Z', hostSessionId: null},
  ])
  const leaderboard = await app.inject({url: base + '/leaderboard', headers: {cookie}})
  assert.deepEqual(leaderboard.json().standings.map(team => [team.id, team.totalPoints]), [[guests, 2], [crew, 0]])
  for (const team of [fixtureId(5), fixtureId(6)]) {
    const session = await app.inject({method: 'POST', url: '/api/games/' + otherGame + '/teams/' + team + '/join', payload: {pin: '5136'}})
    const fullBoard = await readBoard(otherGame, session.headers['set-cookie'].split(';')[0])
    assert.deepEqual(fullBoard.score, {
      lineKeys: ['row_1', 'row_2', 'row_3', 'row_4', 'column_1', 'column_2', 'column_3', 'column_4', 'diagonal_down', 'diagonal_up'],
      bingoCount: 10, bonusPoints: 10, totalPoints: 20,
    })
    assert.deepEqual(fullBoard.openingScore, {bingoCount: 10, bonusPoints: 10})
    assert.deepEqual(fullBoard.spaces[6].bingoLineKeys, ['row_2', 'column_3', 'diagonal_up'])
    const bonuses = await db.selectFrom('scoring_events as e').innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id')
      .where('e.team_id', '=', team).select('bingo_count').orderBy('bingo_count').execute()
    assert.deepEqual(bonuses.map(m => m.bingo_count), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  }
})
