import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {createObjectStorage} from '../server/src/storage/object-storage.ts'
import {sql} from 'kysely'
import {waitForBlockedRequest} from './wait-for-blocked-request.mjs'
import {test} from 'node:test'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

const device = response => ({cookie: response.cookies.map(c => c.name + '=' + c.value).join('; ')})

test('host replaces a forgotten team PIN without reading it or interrupting members', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:setup', 'pipe')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  const storage = createObjectStorage({...env, ...settings('storage.env')})
  let app = createApp(db, storage, undefined, env)
  t.after(async () => { await app.close(); storage.close(); await db.destroy() })
  const gameId = (await app.inject({url: '/api/games/current'})).json().id
  const base = '/api/games/' + gameId
  const read = async (path, headers) => {
    const response = await app.inject({url: base + path, headers})
    assert.equal(response.statusCode, 200)
    return response.json()
  }
  const post = async (path, payload, headers) => app.inject({method: 'POST', url: base + path, payload, headers})
  const claim = await post('/host/claim', {displayName: 'Family', pin: env.HOST_PIN})
  const created = await post('/teams', {displayName: 'Guests', pin: '4512', confirmPin: '4512'})
  const host = device(claim)
  const guest = device(created)
  const teamId = created.json().team.id
  const reset = (pin, headers = host, target = teamId) => post('/host/teams/' + target + '/reset-pin', {pin}, headers)
  const reveal = () => post('/teams/' + teamId + '/reveal-pin', {sessionId: created.json().sessionId}, guest)
  const join = pin => post('/teams/' + teamId + '/join', {pin})

  const saved = await reset('0017')
  assert.equal(saved.statusCode, 200)
  assert.equal(saved.headers['cache-control'], 'private, no-store')
  assert.deepEqual(saved.json(), {sessionId: claim.json().sessionId, hostSessionId: claim.json().hostAccess.hostSessionId})
  assert.deepEqual((await reveal()).json(), {pin: '0017'})
  assert.equal((await join('4512')).statusCode, 401)
  const teammate = await join('0017')
  assert.equal(teammate.statusCode, 200)
  assert.notEqual(teammate.json().sessionId, created.json().sessionId)
  assert.equal(teammate.json().team.id, teamId)

  await t.test('reject invalid values, unauthorized devices and ineligible teams', async () => {
    for (const bad of ['432', 1234, '12345', 'abcd', '1234 ']) assert.equal((await reset(bad)).statusCode, 400)
    assert.equal((await post('/host/teams/' + teamId + '/reset-pin', {pin: '1234', oldPin: '0017'}, host)).statusCode, 400)
    assert.equal((await reset('1111', {})).statusCode, 401)
    assert.equal((await reset('1111', guest)).statusCode, 403)
    assert.equal((await reset('1111', host, claim.json().team.id)).statusCode, 409)
    const other = await db.insertInto('games').values({name: 'Other'}).returning('id').executeTakeFirstOrThrow()
    const rival = await db.insertInto('teams').values({game_id: other.id, display_name: 'Guests'})
      .returning('id').executeTakeFirstOrThrow()
    assert.equal((await reset('1111', host, rival.id)).statusCode, 409)
    assert.deepEqual((await reveal()).json(), {pin: '0017'})
  })

  await t.test('a failed write leaves the old PIN usable', async () => {
    const owner = connectDatabase(env.MIGRATION_DATABASE_URL)
    try {
      await sql`alter table teams add constraint fail_reset check (false) not valid`.execute(owner)
      const failed = await reset('8261')
      assert.equal(failed.statusCode, 503)
      assert.equal(failed.json().code, 'unavailable')
    } finally {
      await sql`alter table teams drop constraint if exists fail_reset`.execute(owner)
      await owner.destroy()
    }
    assert.deepEqual((await reveal()).json(), {pin: '0017'})
    assert.equal((await join('0017')).statusCode, 200)
  })

  await t.test('a host signed out while waiting cannot change a PIN', async () => {
    const secondary = device(await post('/teams/' + claim.json().team.id + '/join', {pin: env.HOST_PIN}))
    let pending
    await db.transaction().execute(async tx => {
      await tx.selectFrom('games').select('id').where('id', '=', gameId).forUpdate().execute()
      pending = reset('1111', secondary)
      await waitForBlockedRequest(tx)
      const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: secondary})
      assert.equal(signedOut.statusCode, 200)
    })
    assert.equal((await pending).statusCode, 403)
    assert.deepEqual((await reveal()).json(), {pin: '0017'})
  })

  await t.test('a join waiting behind a reset cannot use the superseded PIN', async () => {
    let saving, joining
    await db.transaction().execute(async tx => {
      await tx.selectFrom('games').select('id').where('id', '=', gameId).forUpdate().execute()
      saving = reset('0098')
      await waitForBlockedRequest(tx)
      joining = join('0017')
      await waitForBlockedRequest(tx, 2)
    })
    assert.equal((await saving).statusCode, 200)
    const stale = await joining
    assert.equal(stale.statusCode, 401)
    assert.equal(stale.headers['set-cookie'], undefined)
    assert.equal((await join('0098')).statusCode, 200)
  })

  await t.test('reset during play and after End preserves two devices, a bingo, submissions and a pending upload', async () => {
    assert.equal((await post('/host/start', {hostTeamCompetes: true}, host)).statusCode, 200)
    const {boardId} = await read('/session', guest)
    const board = () => read('/boards/' + boardId, guest)
    const {spaces} = await board()
    const jpeg = await sharp({create: {width: 10, height: 10, channels: 3, background: 'green'}}).jpeg().toBuffer()
    for (const space of spaces.slice(0, 5)) {
      const url = base + '/photo-upload-attempts/' + randomUUID()
      const result = await app.inject({method: 'PUT', url, headers: guest, payload: {boardSpaceId: space.id}})
      assert.equal(result.statusCode, 200)
      if (space.position === 5) break
      assert.ok((await fetch(result.json().uploadUrl, {method: 'PUT', body: jpeg, headers: {'content-type': 'image/jpeg'}})).ok)
      assert.equal((await app.inject({method: 'POST', url: url + '/accept', headers: guest})).statusCode, 200)
    }
    const playing = await board()
    assert.equal(playing.score.totalPoints, 2)
    assert.ok(playing.spaces[4].pendingAttemptId)
    assert.ok(playing.spaces[0].currentPhotoVersionId)
    for (const [phase, pin] of [['playing', '0006'], ['ended', '0007']]) {
      if (phase === 'ended') assert.equal((await post('/host/end', undefined, host)).statusCode, 200)
      const log = await read('/host/log', host)
      assert.equal((await reset(pin)).statusCode, 200)
      assert.deepEqual(await board(), {...playing, phase})
      assert.deepEqual(await read('/host/log', host), log)
      assert.deepEqual((await reveal()).json(), {pin})
      assert.equal((await read('/session', device(teammate))).boardId, boardId)
      assert.equal((await join(pin)).json().boardId, boardId)
    }
  })

  await t.test('rotating the host PIN on restart revokes controls and preserves the replacement guest PIN', async () => {
    await app.close()
    const pin = env.HOST_PIN === '0000' ? '0001' : '0000'
    app = createApp(db, storage, undefined, {...env, HOST_PIN: pin})
    assert.equal((await reset('9999')).statusCode, 403)
    assert.deepEqual((await reveal()).json(), {pin: '0007'})
    assert.equal((await join('0006')).statusCode, 401)
    assert.equal((await join('0007')).statusCode, 200)
    const renewed = await post('/host/session', {pin}, host)
    assert.equal(renewed.statusCode, 200)
    const member = claim.cookies[0]
    const renewedHost = {cookie: member.name + '=' + member.value + '; ' + device(renewed).cookie}
    assert.equal((await reset('0312', renewedHost)).statusCode, 200)
    assert.deepEqual((await reveal()).json(), {pin: '0312'})
  })
})
