import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createApp } from '../server/src/app.ts'
import { connectDatabase } from '../server/src/database/connect.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'
import { disposableProject } from './disposable-project.mts'

test('an authorized attempt stages private bytes and leaves its board space empty', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:setup')
  const env = {...settings('services.env'), ...settings('storage.env')}
  const storage = createObjectStorage(env)
  const db = connectDatabase(env.DATABASE_URL)
  const app = createApp(db, storage)
  t.after(async () => { await app.close(); storage.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const pins = settings('team-pins.env')
  const join = async (id, pin) => {
    const reply = await app.inject({method: 'POST', url: base + '/teams/' + id + '/join', payload: {pin}})
    assert.equal(reply.statusCode, 200)
    return {...reply.json(), cookie: reply.headers['set-cookie'].split(';')[0]}
  }
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const read = () => app.inject({url: base + '/boards/' + guest.boardId, headers: {cookie: guest.cookie}})
  const spaces = (await read()).json().spaces
  const attemptId = randomUUID()
  const begin = (cookie = guest.cookie, boardSpaceId = spaces[0].id, id = attemptId) =>
    app.inject({method: 'PUT', url: base + '/photo-upload-attempts/' + id, headers: {cookie}, payload: {boardSpaceId}})
  const first = await begin()
  assert.equal(first.statusCode, 200)
  assert.equal(first.json().state, 'upload_required')
  assert.equal(first.json().attemptId, attemptId)
  const url = new URL(first.json().uploadUrl)
  const key = url.pathname.slice(('/' + env.S3_BUCKET + '/').length)
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh1sAAAAASUVORK5CYII=', 'base64')
  assert.ok((await fetch(url, {method: 'PUT', body: bytes})).ok)
  assert.deepEqual(Buffer.from(await storage.readObject(key)), bytes)
  assert.equal((await fetch(url.origin + url.pathname)).status, 403)
  assert.equal(new URL((await begin()).json().uploadUrl).pathname, url.pathname)
  assert.equal((await read()).json().spaces[0].currentPhotoVersionId, null)

  await t.test('denies another team, device-bound attempt collisions, Free spaces and pre-Start requests', async () => {
    const crew = await join(fixtureId(2), pins.BIRTHDAY_CREW_PIN)
    assert.equal((await begin(crew.cookie)).statusCode, 403)
    assert.equal((await begin('')).statusCode, 401)
    const otherDevice = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
    assert.equal((await begin(otherDevice.cookie)).json().code, 'attempt_conflict')
    assert.equal((await begin(guest.cookie, spaces[1].id)).json().code, 'attempt_conflict')
    await db.updateTable('board_spaces').set({game_challenge_id: null}).where('id', '=', spaces[1].id).execute()
    assert.equal((await begin(guest.cookie, spaces[1].id, randomUUID())).json().code, 'free_space')
    await db.updateTable('games').set({started_at: null}).where('id', '=', fixtureId(1)).execute()
    assert.equal((await begin()).json().code, 'before_start')
    await db.updateTable('games').set({started_at: new Date(), ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
    assert.equal((await begin()).statusCode, 200)
  })

  await t.test('returns the version occupying the space without another upload grant', async () => {
    const version = await db.insertInto('photo_versions').values({upload_attempt_id: attemptId,
      board_space_id: spaces[0].id, source_object_key: 'source/fixture', source_media_type: 'image/png',
      source_size_bytes: bytes.length, is_scoring_eligible: true}).returning('id').executeTakeFirstOrThrow()
    await db.updateTable('board_spaces').set({current_photo_version_id: version.id}).where('id', '=', spaces[0].id).execute()
    const occupied = await begin(guest.cookie, spaces[0].id, randomUUID())
    assert.equal(occupied.statusCode, 200)
    assert.deepEqual(occupied.json(), {state: 'occupied', photoVersionId: version.id})
  })
})
