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
  const app = createApp(db)
  t.after(async () => { await app.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const pins = settings('team-pins.env')
  const join = async (id, pin) => {
    const reply = await app.inject({method: 'POST', url: base + '/teams/' + id + '/join', payload: {pin}})
    assert.equal(reply.statusCode, 200)
    return { ...reply.json(), cookie: reply.headers['set-cookie'].split(';')[0] }
  }
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const crew = await join(fixtureId(2), pins.BIRTHDAY_CREW_PIN)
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
