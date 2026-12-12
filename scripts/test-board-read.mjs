import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../server/src/app.ts'
import { connectDatabase } from '../server/src/database/connect.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { disposableProject } from './disposable-project.mts'

test('each joined device can read its saved bilingual board', async t => {
  const { run, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db, undefined, undefined, settings('services.env'))
  t.after(async () => { await app.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const pins = settings('team-pins.env')
  const join = async (id, pin) => {
    const reply = await app.inject({method: 'POST', url: base + '/teams/' + id + '/join', payload: {pin}})
    assert.equal(reply.statusCode, 200)
    return { ...reply.json(), cookie: reply.cookies.map(c => c.name + '=' + c.value).join('; ') }
  }
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const crew = await join(fixtureId(2), settings('services.env').HOST_PIN)
  const read = (session, boardId = session.boardId, headers = {}) => app.inject({
    method: 'GET', url: base + '/boards/' + boardId, headers: {cookie: session.cookie, ...headers},
  })
  const guestReply = await read(guest)
  assert.equal(guestReply.statusCode, 200)
  const board = guestReply.json()
  assert.equal(board.sessionId, guest.sessionId)
  assert.equal(board.boardId, guest.boardId)
  assert.equal(board.phase, 'playing')
  assert.deepEqual(board.spaces.map(space => space.position), Array.from({length: 16}, (_, i) => i + 1))
  assert.deepEqual(board.spaces[0].challenge, {
    title: {en: 'Balloon pals', es: 'Con globos'},
    description: {en: 'Pose with a guest and a balloon that matches their outfit.', es: 'Posa con alguien y un globo del color de su ropa.'},
    artworkKey: 'balloon',
  })
  const crewReply = await read(crew)
  assert.equal(crewReply.statusCode, 200)
  assert.deepEqual(crewReply.json().spaces.map(space => space.position), board.spaces.map(space => space.position))
  const guestSpaces = new Set(board.spaces.map(space => space.id))
  assert.ok(crewReply.json().spaces.every(space => !guestSpaces.has(space.id)))
  assert.equal((await read(guest, crew.boardId)).statusCode, 403)
  assert.equal((await read(crew, guest.boardId)).statusCode, 403)
  const etag = guestReply.headers.etag
  assert.ok(etag)
  const headers = {'if-none-match': etag}
  const unchanged = await read(guest, guest.boardId, headers)
  assert.equal(unchanged.statusCode, 304)
  assert.equal(unchanged.body, '')
  assert.match(unchanged.headers['cache-control'], /private/)
  assert.equal((await read(crew, guest.boardId, headers)).statusCode, 403)
  const teammate = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  assert.equal((await read(teammate, guest.boardId, headers)).statusCode, 200)
  await db.updateTable('game_challenges').set({title_es: 'Con amigos'}).where('id', '=', fixtureId(409)).execute()
  const edited = await read(guest, guest.boardId, headers)
  assert.equal(edited.json().spaces[0].challenge.title.es, 'Con amigos')
  assert.notEqual(edited.headers.etag, etag)
  await db.updateTable('games').set({ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
  assert.equal((await read(guest)).json().phase, 'ended')
  await db.updateTable('board_spaces').set({game_challenge_id: null}).where('id', '=', board.spaces[0].id).execute()
  assert.equal((await read(guest)).json().spaces[0].challenge, null)
  await db.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', guest.sessionId).execute()
  assert.equal((await read(guest, guest.boardId, {'if-none-match': '*'})).statusCode, 401)
})

test('a joined guest sees dense ranks and only the public totals for their game', async t => {
  const { run, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db, undefined, undefined, settings('services.env'))
  t.after(async () => { await app.close(); await db.destroy() })
  const game = fixtureId(1)
  const other = fixtureId(4)
  await db.insertInto('games').values({id: other, name: 'Other game'}).execute()
  await db.insertInto('teams').values([
    {id: fixtureId(5), game_id: other, display_name: 'Other team'},
    {id: fixtureId(6), game_id: game, display_name: 'Wildcats'},
    {id: fixtureId(7), game_id: game, display_name: 'Águilas'},
    {id: fixtureId(8), game_id: game, display_name: 'Lions'},
    {id: fixtureId(9), game_id: game, display_name: 'Bears'},
  ]).execute()
  // Multiple lines and bonuses on one event must count independently.
  for (const [key, lines, bonuses] of [
    [6, ['row_1', 'row_2', 'row_3', 'column_4'], [1, 2, 3]],
    [7, ['row_1', 'row_2', 'row_3'], [1, 2, 3]],
    [8, ['row_1', 'row_2', 'row_3', 'row_4', 'column_1'], [5]],
    [9, ['row_1', 'row_2', 'column_1', 'column_2'], [4]],
  ]) {
    const {id} = await db.insertInto('scoring_events').values({game_id: game, team_id: fixtureId(key),
      event_type: 'game_start', sequence_number: key}).returning('id').executeTakeFirstOrThrow()
    await db.insertInto('bingo_lines').values(lines.map(line_key => ({scoring_event_id: id, line_key}))).execute()
    await db.insertInto('milestone_bonuses').values(bonuses.map(bingo_count => ({scoring_event_id: id, bingo_count}))).execute()
  }
  const base = '/api/games/' + game
  const join = await app.inject({method: 'POST', url: base + '/teams/' + fixtureId(3) + '/join',
    payload: {pin: settings('team-pins.env').PARTY_GUESTS_PIN}})
  assert.equal(join.statusCode, 200)
  const sessionId = join.json().sessionId
  const headers = {cookie: join.headers['set-cookie'].split(';')[0]}
  const url = base + '/leaderboard'
  const reply = await app.inject({url, headers})
  assert.equal(reply.statusCode, 200)
  assert.match(reply.headers['cache-control'], /private, no-store/)
  assert.deepEqual(reply.json(), {sessionId, phase: 'playing', standings: [
    {id: fixtureId(6), displayName: 'Wildcats', bingoCount: 4, bonusPoints: 3, totalPoints: 7, rank: 1},
    {id: fixtureId(7), displayName: 'Águilas', bingoCount: 3, bonusPoints: 3, totalPoints: 6, rank: 2},
    {id: fixtureId(8), displayName: 'Lions', bingoCount: 5, bonusPoints: 1, totalPoints: 6, rank: 2},
    {id: fixtureId(9), displayName: 'Bears', bingoCount: 4, bonusPoints: 1, totalPoints: 5, rank: 3},
    {id: fixtureId(2), displayName: 'Birthday Crew', bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 4},
    {id: fixtureId(3), displayName: 'Party Guests', bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 4},
  ]})
  const tag = reply.headers.etag
  assert.ok(tag)
  const conditional = {...headers, 'if-none-match': tag}
  const unchanged = await app.inject({url, headers: conditional})
  assert.equal(unchanged.statusCode, 304)
  assert.equal(unchanged.body, '')
  assert.equal(unchanged.headers.etag, tag)
  assert.match(unchanged.headers.vary, /Cookie/)
  assert.match(unchanged.headers['cache-control'], /private, no-store/)
  const secondPhone = await app.inject({method: 'POST', url: base + '/teams/' + fixtureId(3) + '/join',
    payload: {pin: settings('team-pins.env').PARTY_GUESTS_PIN}})
  const separate = await app.inject({url, headers: {...conditional, cookie: secondPhone.headers['set-cookie'].split(';')[0]}})
  assert.equal(separate.statusCode, 200)
  assert.notEqual(separate.headers.etag, tag)
  assert.equal((await app.inject({url, headers: {'if-none-match': '*'}})).statusCode, 401)
  assert.equal((await app.inject({url: '/api/games/' + other + '/leaderboard', headers: conditional})).statusCode, 401)
  assert.equal((await app.inject({url: url + '?teamId=' + fixtureId(5), headers})).statusCode, 400)
  await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', sessionId).execute()
  const expired = await app.inject({url, headers: conditional})
  assert.equal(expired.statusCode, 401)
  assert.equal(expired.json().code, 'session_expired')
})
