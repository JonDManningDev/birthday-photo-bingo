import { setTimeout as delay } from 'node:timers/promises'
import http from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { runOnce } from 'graphile-worker'
import pg from 'pg'
import sharp from 'sharp'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { uploadPhoto } from '../client/src/photo-uploads/api.ts'
import { createApp } from '../server/src/app.ts'
import { connectDatabase } from '../server/src/database/connect.ts'
import { prepareLocalGame } from '../server/src/database/seed.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'
import { cleanupPhotoUploads } from '../server/src/photo-uploads/cleanup.ts'
import { processPhoto } from '../server/src/photo-renditions/process-photo.ts'
import { disposableProject } from './disposable-project.mts'

async function uploadGame(t) {
  const {run, settings, cleanup} = disposableProject()
  const closeClients = []
  t.after(async () => {
    try {
      for (const close of closeClients.reverse()) await close()
    } finally {
      cleanup()
    }
  })
  run('local:setup')
  run('local:seed')
  const env = {...settings('services.env'), ...settings('storage.env')}
  const storage = createObjectStorage(env)
  const db = connectDatabase(env.DATABASE_URL)
  const queue = new pg.Client({connectionString: env.WORKER_DATABASE_URL})
  await queue.connect()
  closeClients.push(() => queue.end())
  const app = createApp(db, storage, undefined, env)
  closeClients.push(async () => { await app.close(); storage.close(); await db.destroy() })
  const base = '/api/games/' + fixtureId(1)
  const pins = {...settings('team-pins.env'), HOST_PIN: env.HOST_PIN}
  const join = async (id, pin) => {
    const reply = await app.inject({method: 'POST', url: base + '/teams/' + id + '/join', payload: {pin}})
    assert.equal(reply.statusCode, 200)
    const cookies = reply.cookies.map(c => c.name + '=' + c.value)
    return {...reply.json(), cookie: cookies[0], controls: cookies.join('; ')}
  }
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const read = (phone = guest) => app.inject({url: base + '/boards/' + phone.boardId, headers: {cookie: phone.cookie}})
  const spaces = (await read()).json().spaces
  const attemptId = randomUUID()
  const begin = (cookie = guest.cookie, boardSpaceId = spaces[0].id, id = attemptId) =>
    app.inject({method: 'PUT', url: base + '/photo-upload-attempts/' + id, headers: {cookie}, payload: {boardSpaceId}})
  const status = (id = attemptId, cookie = guest.cookie) => app.inject({
    url: base + '/photo-upload-attempts/' + id, headers: {cookie},
  })
  const bytes = await sharp({create: {width: 4, height: 4, channels: 3, background: 'red'}}).jpeg().toBuffer()
  const accept = (id, cookie = guest.cookie) => app.inject({method: 'POST',
    url: base + '/photo-upload-attempts/' + id + '/accept', headers: {cookie}})
  async function stage(space, cookie = guest.cookie) {
    const id = randomUUID()
    const response = await begin(cookie, space.id, id)
    assert.equal(response.json().state, 'upload_required')
    const url = response.json().uploadUrl
    assert.ok((await fetch(url, {method: 'PUT', body: bytes, headers: {'content-type': 'image/jpeg'}})).ok)
    return {id, url, cookie}
  }

  const play = async (space, cookie = guest.cookie) => {
    const {id} = await stage(space, cookie)
    const response = await accept(id, cookie)
    assert.equal(response.statusCode, 200)
    return response.json()
  }
  return {app, db, queue, base, pins, env, storage, join, guest, spaces, read, attemptId, begin, status, accept, stage, bytes, play, closeClients}
}

test('a joined phone stages a private photo and receives a durable acceptance', async t => {
  const {app, db, queue, base, pins, env, storage, join, guest, spaces, read, attemptId,
    begin, status, accept, stage, bytes, play} = await uploadGame(t)
  assert.equal((await status()).json().code, 'attempt_not_found')
  t.mock.timers.enable({apis: ['Date'], now: Date.now() - 360_000})
  const stale = await begin()
  t.mock.timers.reset()
  const expired = await fetch(stale.json().uploadUrl, {method: 'PUT', body: 'expired'})
  assert.ok([400, 403].includes(expired.status))
  assert.match(await expired.text(), /expired|date is too old/i)
  assert.deepEqual((await status()).json(), {state: 'upload_required', attemptId})
  assert.equal((await read()).json().spaces[0].pendingAttemptId, attemptId)
  const first = await begin()
  assert.equal(first.statusCode, 200)
  assert.equal(first.json().state, 'upload_required')
  assert.equal(first.json().attemptId, attemptId)
  const url = new URL(first.json().uploadUrl)
  const key = url.pathname.slice(('/' + env.S3_BUCKET + '/').length)
  assert.ok((await fetch(url, {method: 'PUT', body: bytes, headers: {'content-type': 'image/jpeg'}})).ok)
  assert.deepEqual((await status()).json(), {state: 'staged', attemptId})
  assert.deepEqual(Buffer.from(await storage.readObject(key)), bytes)
  assert.equal((await fetch(url.origin + url.pathname)).status, 403)
  const repeated = (await begin()).json()
  assert.equal(repeated.state, 'staged')
  assert.deepEqual(repeated, {state: 'staged', attemptId})
  assert.equal((await read()).json().spaces[0].currentPhotoVersionId, null)

  await t.test('denies another team, device-bound attempt collisions, Free spaces and pre-Start requests', async () => {
    const crew = await join(fixtureId(2), pins.HOST_PIN)
    assert.equal((await begin(crew.cookie)).statusCode, 403)
    assert.equal((await begin('')).statusCode, 401)
    const otherDevice = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
    assert.equal((await status(attemptId, otherDevice.cookie)).statusCode, 404)
    assert.equal((await status(attemptId, crew.cookie)).statusCode, 404)
    await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', crew.sessionId).execute()
    assert.equal((await status(attemptId, crew.cookie)).json().code, 'session_expired')
    const otherBoard = await app.inject({url: base + '/boards/' + guest.boardId, headers: {cookie: otherDevice.cookie}})
    assert.equal(otherBoard.json().spaces[0].pendingAttemptId, null)
    assert.equal((await begin(otherDevice.cookie)).json().code, 'attempt_conflict')
    assert.equal((await begin(guest.cookie, spaces[1].id)).json().code, 'attempt_conflict')
    await db.updateTable('board_spaces').set({game_challenge_id: null}).where('id', '=', spaces[1].id).execute()
    assert.equal((await begin(guest.cookie, spaces[1].id, randomUUID())).json().code, 'free_space')
    await db.updateTable('games').set({started_at: null}).where('id', '=', fixtureId(1)).execute()
    assert.equal((await begin()).json().code, 'before_start')
    assert.equal((await accept(attemptId)).json().code, 'before_start')
    await db.updateTable('games').set({started_at: new Date(), ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
    assert.equal((await begin()).statusCode, 200)
  })

  await t.test('revoking a phone while begin waits prevents a new upload grant', async () => {
    const second = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
    const locker = new pg.Client({connectionString: env.DATABASE_URL})
    await locker.connect()
    try {
      await locker.query('begin')
      await locker.query('select id from games where id = $1 for update', [fixtureId(1)])
      const granting = begin(second.cookie, spaces[2].id, randomUUID()).then(reply => reply)
      let waiting = false
      for (let tries = 0; tries < 100 && !waiting; tries++) {
        const blocked = await locker.query('select exists(select from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))) as waiting')
        waiting = blocked.rows[0].waiting
        if (!waiting) await delay(20)
      }
      assert.ok(waiting, 'begin must have reached the locked game')
      await locker.query('update team_sessions set revoked_at = clock_timestamp() where id = $1', [second.sessionId])
      await locker.query('commit')
      const response = await granting
      assert.equal(response.statusCode, 401)
      assert.equal(response.json().code, 'session_expired')
    } finally {
      await locker.end()
    }
  })

  await t.test('invalid bodies retain their HTTP status and translated error code', async () => {
    for (const [type, payload, status, code] of [
      ['application/json', '{', 400, 'invalid_request'],
      ['application/octet-stream', 'abc', 415, 'unsupported_media_type'],
      ['application/json', JSON.stringify('a'.repeat(1024 * 1024)), 413, 'request_too_large'],
    ]) {
      const response = await app.inject({method: 'PUT', url: base + '/photo-upload-attempts/' + randomUUID(),
        headers: {cookie: guest.cookie, 'content-type': type}, payload})
      assert.equal(response.statusCode, status)
      assert.equal(response.json().code, code)
      assert.ok(response.json().requestId)
    }
  })

  await t.test('an absent upload receives a recoverable error from the acceptance route', async () => {
    const id = randomUUID()
    assert.equal((await begin(guest.cookie, spaces[2].id, id)).statusCode, 200)
    const response = await app.inject({method: 'POST', url: base + '/photo-upload-attempts/' + id + '/accept', headers: {cookie: guest.cookie}})
    assert.equal(response.json().code, 'upload_missing')
    assert.equal(response.statusCode, 404)
  })

  await t.test('accepts verified bytes and returns their durable cutoff receipt on retry', async () => {
    await db.updateTable('games').set({ended_at: null}).where('id', '=', fixtureId(1)).execute()
    const response = await accept(attemptId)
    assert.equal(response.statusCode, 200)
    const receipt = response.json()
    assert.equal(receipt.state, 'accepted')
    assert.equal(receipt.attemptId, attemptId)
    assert.equal(receipt.boardSpaceId, spaces[0].id)
    assert.equal(receipt.isScoringEligible, true)
    assert.match(receipt.score.eventId, /^[a-f0-9-]{36}$/)
    assert.deepEqual(receipt.score, {eventId: receipt.score.eventId, lineKeys: [], bingoCounts: [], milestones: [],
      pointsEarned: 0, bingoCount: 0, bonusPoints: 0, totalPoints: 0})
    assert.ok(Number.isFinite(Date.parse(receipt.acceptedAt)))
    const acceptedSpace = (await read()).json().spaces[0]
    assert.equal(acceptedSpace.currentPhotoVersionId, receipt.photoVersionId)
    assert.equal(acceptedSpace.processingStatus, 'pending')
    assert.equal(acceptedSpace.isScoringEligible, true)
    assert.equal(await storage.hasObject(key), false, 'acceptance releases staging')
    await db.updateTable('games').set({ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
    assert.ok((await fetch(url, {method: 'PUT', body: 'different bytes'})).ok)
    assert.deepEqual((await status()).json(), receipt)
    assert.deepEqual((await accept(attemptId)).json(), receipt)
    const source = await db.selectFrom('photo_versions').select(['source_object_key', 'large_object_key'])
      .where('id', '=', receipt.photoVersionId).executeTakeFirstOrThrow()
    assert.equal(source.large_object_key, source.source_object_key)
    assert.notEqual(source.large_object_key, key)
    assert.deepEqual(Buffer.from(await storage.readObject(source.source_object_key)), bytes)
  })

  await t.test('only a fully decoded metadata-free gallery JPEG within both limits can complete a space', async () => {
    await db.updateTable('games').set({ended_at: null}).where('id', '=', fixtureId(1)).execute()
    const staged = await stage(spaces[3])
    const put = async (image, type) => {
      const headers = type ? {'content-type': type} : {}
      assert.ok((await fetch(staged.url, {method: 'PUT', body: image, headers})).ok)
      return accept(staged.id)
    }
    const jpeg = (width, height) => sharp({create: {width, height, channels: 3, background: 'blue'}}).jpeg().toBuffer()
    const large = await jpeg(2048, 1024)
    // JPEG permits fill bytes before a marker. Keep a valid image at exactly the size boundary.
    const padded = size => Buffer.concat([large.subarray(0, -2), Buffer.alloc(size - large.length, 0xff), large.subarray(-2)])
    const comment = Buffer.from([0xff, 0xfe, 0, 5, 71, 80, 83])
    const counts = async () => (await queue.query(`select
      (select count(*) from photo_versions) as versions,
      (select count(*) from graphile_worker.jobs where task_identifier = 'process_photo') as jobs`)).rows[0]
    const before = await counts()
    const events = () => db.selectFrom('scoring_events').select('id').orderBy('id').execute()
    const history = await events()
    for (const [name, image, code = 'invalid_image', type = 'image/jpeg'] of [
      ['wrong declaration', bytes, 'invalid_image', 'image/png'],
      ['missing declaration', bytes, 'invalid_image', null],
      ['PNG', await sharp(bytes).png().toBuffer()],
      ['GIF', await sharp(bytes).gif().toBuffer()],
      ['missing end', large.subarray(0, -2)],
      ['corrupt scan', Buffer.concat([large.subarray(0, -512), large.subarray(-2)])],
      ['trailing data', Buffer.concat([bytes, bytes])],
      ['EXIF', await sharp(bytes).withExif({IFD0: {Artist: 'guest'}}).jpeg().toBuffer()],
      ['XMP', await sharp(bytes).withXmp('<xmp>location</xmp>').jpeg().toBuffer()],
      ['arbitrary ICC profile', await sharp(bytes).withIccProfile('p3').jpeg().toBuffer()],
      ['comment after scan', Buffer.concat([bytes.subarray(0, -2), comment, bytes.subarray(-2)])],
      ['oversized', padded(2097153), 'image_too_large'],
      ['wide', await jpeg(2049, 10), 'image_too_large'],
      ['tall', await jpeg(10, 2049), 'image_too_large'],
    ]) {
      const response = await put(image, type)
      assert.equal(response.json().code, code, name)
      assert.equal(response.statusCode, code === 'invalid_image' ? 422 : 413, name)
      assert.equal((await read()).json().spaces[3].currentPhotoVersionId, null)
    }
    assert.deepEqual(await counts(), before)
    assert.deepEqual(await events(), history)
    const boundary = padded(2097152)
    const receipt = (await put(boundary, 'image/jpeg')).json()
    assert.equal(receipt.state, 'accepted')
    const {large_object_key: key} = await db.selectFrom('photo_versions').select('large_object_key')
      .where('id', '=', receipt.photoVersionId).executeTakeFirstOrThrow()
    assert.deepEqual(Buffer.from(await storage.readObject(key)), boundary)
    await db.updateTable('games').set({ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
  })

  await t.test('first of two teammates wins one queued version after End', async () => {
    const teammate = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
    const [one, two] = await Promise.all([stage(spaces[4]), stage(spaces[4], teammate.cookie)])
    assert.equal((await accept(one.id, two.cookie)).json().code, 'attempt_not_found')
    assert.equal((await accept(one.id, '')).statusCode, 401)
    const responses = await Promise.all([accept(one.id), accept(two.id, two.cookie)])
    const winners = responses.map(r => r.json()).filter(r => r.state === 'accepted')
    const losers = responses.map(r => r.json()).filter(r => r.state === 'occupied')
    assert.equal(winners.length, 1)
    assert.deepEqual(losers, [{state: 'occupied', photoVersionId: winners[0].photoVersionId}])
    assert.equal(winners[0].isScoringEligible, false)
    assert.equal((await read()).json().spaces[4].isScoringEligible, false)
    const jobs = await queue.query("select key, task_identifier from graphile_worker.jobs where key = $1",
      ['process_photo:' + winners[0].photoVersionId])
    assert.deepEqual(jobs.rows, [{key: 'process_photo:' + winners[0].photoVersionId, task_identifier: 'process_photo'}])
    const versions = await db.selectFrom('photo_versions').where('board_space_id', '=', spaces[4].id).select('id').execute()
    assert.deepEqual(versions, [{id: winners[0].photoVersionId}])
  })

  await t.test('queue failure rolls back acceptance and a retry uses the staged bytes', async () => {
    const staged = await stage(spaces[5])
    await queue.query('revoke execute on function jobs_api.enqueue_photo_processing(uuid) from bingo_app')
    try {
      assert.equal((await accept(staged.id)).statusCode, 503)
      assert.equal((await read()).json().spaces[5].currentPhotoVersionId, null)
      assert.equal((await db.selectFrom('photo_versions').where('upload_attempt_id', '=', staged.id).select('id').execute()).length, 0)
    } finally {
      await queue.query('grant execute on function jobs_api.enqueue_photo_processing(uuid) to bingo_app')
    }
    assert.deepEqual((await status(staged.id)).json(), {state: 'staged', attemptId: staged.id})
    const replies = await Promise.all([accept(staged.id), accept(staged.id)])
    assert.equal(replies[0].json().state, 'accepted')
    const receipt = replies[0].json()
    assert.deepEqual(replies[1].json(), receipt)
    assert.deepEqual((await status(staged.id)).json(), receipt)
    assert.equal(receipt.isScoringEligible, false)
    assert.equal((await read()).json().spaces[5].currentPhotoVersionId, receipt.photoVersionId)
    const jobs = await queue.query('select key from graphile_worker.jobs where key = $1', ['process_photo:' + receipt.photoVersionId])
    assert.equal(jobs.rowCount, 1)
  })

  await t.test('an acceptance waiting on End records the committed cutoff', async () => {
    await db.updateTable('games').set({ended_at: null}).where('id', '=', fixtureId(1)).execute()
    const crew = await join(fixtureId(2), pins.HOST_PIN)
    const other = (await read(crew)).json().spaces
    for (const space of other.slice(0, 3)) await play(space, crew.cookie)
    const staged = await stage(other[3], crew.cookie)
    const end = new pg.Client({connectionString: env.DATABASE_URL})
    await end.connect()
    try {
      await end.query('begin')
      const ended = await end.query('update games set ended_at = clock_timestamp() where id = $1 returning ended_at', [fixtureId(1)])
      const accepting = accept(staged.id, crew.cookie).then(response => response.json())
      let waiting = false
      for (let i = 0; i < 100 && !waiting; i++) {
        const blocked = await end.query('select exists(select from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))) as waiting')
        waiting = blocked.rows[0].waiting
        if (!waiting) await delay(20)
      }
      assert.ok(waiting, 'acceptance should wait for the End transaction')
      await end.query('commit')
      const receipt = await accepting
      assert.equal(receipt.state, 'accepted')
      assert.equal(receipt.isScoringEligible, false)
      assert.equal(receipt.score, null)
      const board = (await read(crew)).json()
      assert.equal(board.spaces[3].currentPhotoVersionId, receipt.photoVersionId)
      assert.deepEqual(board.score, {lineKeys: [], bingoCount: 0, bonusPoints: 0, totalPoints: 0})
      assert.ok(Date.parse(receipt.acceptedAt) >= ended.rows[0].ended_at.getTime())
      assert.deepEqual((await accept(staged.id, crew.cookie)).json(), receipt)
    } finally {
      await end.end()
    }
  })

  await t.test('returns the version occupying the space without another upload grant', async () => {
    const version = {id: (await read()).json().spaces[0].currentPhotoVersionId}
    const occupied = await begin(guest.cookie, spaces[0].id, randomUUID())
    assert.equal(occupied.statusCode, 200)
    assert.deepEqual(occupied.json(), {state: 'occupied', photoVersionId: version.id})
  })
})

async function cleanupGame(t) {
  const game = await uploadGame(t)
  const {db, queue, env, guest, base} = game
  const faults = {denyDelete: false, age: new Set()}
  const proxy = http.createServer((request, response) => {
    if (request.method === 'DELETE' && faults.denyDelete) {
      response.writeHead(403).end()
      return
    }
    const upstream = http.request(new URL(request.url, env.S3_ENDPOINT), {headers: request.headers, method: request.method}, result => {
      // Age the stored timestamps at the Garage boundary without waiting a day.
      if (request.method === 'HEAD' && faults.age.has(request.url.split('?')[0])) {
        result.headers['last-modified'] = new Date(Date.now() - 25 * 3600_000).toUTCString()
      }
      response.writeHead(result.statusCode, result.headers)
      result.pipe(response)
    })
    request.pipe(upstream)
  }).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const workerStorage = createObjectStorage({...env, S3_ENDPOINT: 'http://127.0.0.1:' + proxy.address().port})
  const worker = connectDatabase(env.WORKER_DATABASE_URL)
  const api = createApp(db, workerStorage, undefined, env)
  const accept = id => api.inject({method: 'POST', url: base + '/photo-upload-attempts/' + id + '/accept',
    headers: {cookie: guest.cookie}})
  game.closeClients.push(async () => {await api.close(); workerStorage.close(); proxy.close(); await worker.destroy()})
  const sweep = async () => {
    await queue.query("select graphile_worker.add_job('cleanup_photo_uploads')")
    await runOnce({connectionString: env.WORKER_DATABASE_URL, taskList: {cleanup_photo_uploads: cleanupPhotoUploads(worker, workerStorage)}})
    assert.equal((await queue.query("select from graphile_worker.jobs where task_identifier = 'cleanup_photo_uploads'")).rowCount, 0)
  }
  const processPhotos = () => runOnce({connectionString: env.WORKER_DATABASE_URL,
    taskList: {process_photo: processPhoto(worker, workerStorage)}})
  return {...game, faults, sweep, accept, processPhotos}
}

test('cleanup retires only abandoned staging while active recovery and recent PUTs stay usable', async t => {
  const {db, storage, stage, accept, begin, status, spaces, guest, bytes, sweep, faults} = await cleanupGame(t)
  const abandoned = await stage(spaces[0])
  const recovering = await stage(spaces[1])
  const recent = await stage(spaces[2])
  await db.updateTable('photo_upload_attempts').set({created_at: new Date(Date.now() - 25 * 3600_000)}).execute()
  for (const attempt of [abandoned, recovering]) faults.age.add(new URL(attempt.url).pathname)
  assert.equal((await status(recovering.id)).json().state, 'staged')
  await sweep()
  assert.equal(await storage.hasObject('staging/' + abandoned.id), false)
  assert.equal((await status(abandoned.id)).json().state, 'upload_required')
  for (const {id} of [recent, recovering]) assert.equal((await accept(id)).json().state, 'accepted')
  const renewed = (await begin(guest.cookie, spaces[0].id, abandoned.id)).json()
  const put = url => fetch(url, {method: 'PUT', body: bytes, headers: {'content-type': 'image/jpeg'}})
  assert.ok((await put(renewed.uploadUrl)).ok)
  assert.ok((await put(abandoned.url)).ok)
  await sweep()
  assert.equal(await storage.hasObject('staging/' + abandoned.id), false)
  assert.equal((await accept(abandoned.id)).json().state, 'accepted')
})

test('deletion failure leaves rollback recoverable and the worker removes only unreferenced candidates', async t => {
  const {stage, spaces, accept, status, storage, queue, sweep, faults, db, bytes, join, pins} = await cleanupGame(t)
  const staged = await stage(spaces[0])
  const teammate = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const competing = await stage(spaces[0], teammate.cookie)
  const gallery = async () => Array.fromAsync(storage.listKeys('gallery/')).then(pages => pages.flat())
  faults.denyDelete = true
  await queue.query('revoke execute on function jobs_api.enqueue_photo_processing(uuid) from bingo_app')
  try {
    assert.equal((await accept(staged.id)).statusCode, 503)
  } finally {
    await queue.query('grant execute on function jobs_api.enqueue_photo_processing(uuid) to bingo_app')
  }
  assert.equal((await gallery()).length, 1)
  faults.denyDelete = false
  await sweep()
  assert.equal((await status(staged.id)).json().state, 'staged')
  faults.denyDelete = true
  const receipt = (await accept(staged.id)).json()
  assert.equal(receipt.state, 'accepted')
  assert.ok(await storage.hasObject('staging/' + staged.id))
  assert.deepEqual((await status(competing.id, competing.cookie)).json(),
    {state: 'occupied', photoVersionId: receipt.photoVersionId})
  const version = await db.selectFrom('photo_versions').where('upload_attempt_id', '=', staged.id)
    .select(['id', 'source_object_key']).executeTakeFirstOrThrow()
  assert.equal(version.id, receipt.photoVersionId)
  faults.denyDelete = false
  await sweep()
  await sweep()
  assert.equal(await storage.hasObject('staging/' + staged.id), false)
  assert.equal(await storage.hasObject('staging/' + competing.id), false)
  assert.deepEqual(await gallery(), [version.source_object_key])
  assert.deepEqual(Buffer.from(await storage.readObject(version.source_object_key)), bytes)
  assert.deepEqual((await accept(staged.id)).json(), receipt)
})

test('a sweep during acceptance and loss of the PostgreSQL COMMIT reply preserve the installed gallery', async t => {
  const {stage, spaces, accept, storage, env, guest, base, bytes, sweep, db, app, processPhotos, closeClients} = await cleanupGame(t)
  const staged = await stage(spaces[0])
  const url = new URL(env.DATABASE_URL)
  const target = {host: url.hostname, port: Number(url.port)}
  let dropped = false
  const proxy = net.createServer(client => {
    const upstream = net.connect(target)
    client.pipe(upstream)
    client.on('close', () => upstream.destroy())
    upstream.on('close', () => client.destroy())
    upstream.on('error', () => client.destroy())
    client.on('error', () => upstream.destroy())
    upstream.on('data', chunk => {
      if (!dropped && chunk.includes('COMMIT\0')) {
        dropped = true
        client.destroy()
      } else client.write(chunk)
    })
  }).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  url.port = proxy.address().port
  const connection = connectDatabase(url.href)
  const api = createApp(connection, storage, undefined, env)
  closeClients.push(async () => {await api.close(); await connection.destroy(); proxy.close()})
  await api.ready()
  const locker = new pg.Client({connectionString: env.DATABASE_URL})
  await locker.connect()
  let response
  try {
    await locker.query('begin')
    await locker.query('select id from games for update')
    response = api.inject({method: 'POST', url: base + '/photo-upload-attempts/' + staged.id + '/accept',
      headers: {cookie: guest.cookie}}).then(reply => reply)
    let waiting = false
    for (let i = 0; !waiting && i < 100; i++) {
      await locker.query('select pg_stat_clear_snapshot()')
      waiting = (await locker.query('select from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))')).rowCount > 0
      if (!waiting) await delay(20)
    }
    assert.ok(waiting, 'acceptance has written its private candidate and is waiting for the game')
    await sweep()
    await locker.query('commit')
  } finally {
    await locker.end()
  }
  assert.equal((await response).statusCode, 503)
  assert.ok(dropped, 'the database committed before the connection closed')
  const installed = await db.selectFrom('photo_versions').select('id').executeTakeFirstOrThrow()
  const receipt = (await accept(staged.id)).json()
  assert.equal(receipt.state, 'accepted')
  assert.equal(receipt.photoVersionId, installed.id)
  await processPhotos()
  await sweep()
  assert.equal(await storage.hasObject('staging/' + staged.id), false)
  assert.deepEqual((await accept(staged.id)).json(), receipt)
  assert.deepEqual(await db.selectFrom('photo_versions').select('id').execute(), [{id: receipt.photoVersionId}])
  const grant = await app.inject({url: base + '/boards/' + guest.boardId + '/photos/' + receipt.photoVersionId + '/large',
    headers: {cookie: guest.cookie}})
  assert.equal(grant.statusCode, 200)
  assert.deepEqual(Buffer.from(await (await fetch(grant.json().url)).arrayBuffer()), bytes)
})

test('all ten lines count once and recovery preserves the original multi-line score after later plays', async t => {
  const {spaces, play, read, status, accept, begin, guest, app, stage} = await uploadGame(t)
  for (const space of spaces.slice(0, 12)) await play(space)
  await play(spaces[13])
  const staged = await stage(spaces[12])

  // The server commits and sends the reply, but the phone loses it before reading the result.
  const signedUpload = globalThis.fetch
  let cookie = guest.cookie
  let jump
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!url.startsWith('/api/')) return signedUpload(url, options)
    const response = await app.inject({url, method: options.method, headers: {cookie, ...Object.fromEntries(options.headers)}, payload: options.body})
    if (url.endsWith('/accept') && !jump) {
      jump = response.json()
      throw new Error('Lost acceptance reply')
    }
    return new Response(response.body, {status: response.statusCode})
  })
  const recover = () => uploadPhoto(fixtureId(1), spaces[12].id, staged.id, undefined, true, new AbortController().signal, guest.sessionId)
  await assert.rejects(recover(), /Lost acceptance reply/)
  assert.deepEqual(jump.score, {eventId: jump.score.eventId, lineKeys: ['column_1', 'diagonal_up'],
    bingoCounts: [5, 6], milestones: [5, 6], pointsEarned: 4, bingoCount: 6, bonusPoints: 6, totalPoints: 12})
  await play(spaces[14])
  const last = await play(spaces[15])
  assert.deepEqual(last.score, {eventId: last.score.eventId, lineKeys: ['row_4', 'column_4', 'diagonal_down'],
    bingoCounts: [8, 9, 10], milestones: [8, 9, 10], pointsEarned: 6, bingoCount: 10, bonusPoints: 10, totalPoints: 20})
  assert.deepEqual((await read()).json().score, {lineKeys: ['row_1', 'row_2', 'row_3', 'row_4',
    'column_1', 'column_2', 'column_3', 'column_4', 'diagonal_down', 'diagonal_up'],
    bingoCount: 10, bonusPoints: 10, totalPoints: 20})
  assert.deepEqual((await status(jump.attemptId)).json(), jump)
  assert.deepEqual((await accept(jump.attemptId)).json(), jump)
  assert.deepEqual((await begin(guest.cookie, jump.boardSpaceId, jump.attemptId)).json(), jump)

  assert.deepEqual(await recover(), {state: 'processing', score: jump.score})
  cookie = ''
  await assert.rejects(recover(), /session_required/)
})

test('two teams and a teammate contest the first milestone before a partially claimed jump', async t => {
  const {app, base, db, join, pins, stage, play, read, guest, spaces, accept, queue, status} = await uploadGame(t)
  const crew = await join(fixtureId(2), pins.HOST_PIN)
  const teammate = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const other = (await read(crew)).json().spaces
  for (const space of spaces.slice(0, 3)) await play(space)
  for (const space of other.slice(0, 3)) await play(space, crew.cookie)
  const attempts = await Promise.all([stage(spaces[3]), stage(spaces[3], teammate.cookie), stage(other[3], crew.cookie)])
  assert.equal((await read()).json().score.totalPoints, 0)
  const replies = await Promise.all(attempts.map(async a => (await accept(a.id, a.cookie)).json()))
  const guestPlay = replies.slice(0, 2).find(r => r.state === 'accepted')
  const loser = replies.findIndex(r => r.state === 'occupied')
  assert.deepEqual(replies[loser], {state: 'occupied', photoVersionId: guestPlay.photoVersionId})
  assert.deepEqual((await status(attempts[loser].id, attempts[loser].cookie)).json(), replies[loser])
  assert.equal((await status(guestPlay.attemptId, attempts[loser].cookie)).statusCode, 404)
  assert.equal((await accept(guestPlay.attemptId, attempts[loser].cookie)).statusCode, 404)
  const submitter = attempts.find(attempt => attempt.id === guestPlay.attemptId)
  assert.deepEqual((await status(guestPlay.attemptId, submitter.cookie)).json(), guestPlay)
  assert.deepEqual((await accept(guestPlay.attemptId, submitter.cookie)).json(), guestPlay)
  const teammateBoard = (await read(attempts[loser].cookie === guest.cookie ? guest : teammate)).json()
  assert.equal(teammateBoard.spaces[3].pendingAttemptId, null)
  assert.deepEqual(teammateBoard.score, {lineKeys: ['row_1'], bingoCount: 1,
    bonusPoints: guestPlay.score.bonusPoints, totalPoints: guestPlay.score.totalPoints})
  // Two opening evaluations and six zero-point plays precede the race.
  const events = await db.selectFrom('scoring_events')
    .select(['id', 'team_id', 'sequence_number', 'photo_version_id'])
    .where('game_id', '=', fixtureId(1)).where('sequence_number', '>', 8).orderBy('sequence_number').execute()
  assert.deepEqual(events.map(event => event.sequence_number), [9, 10])
  const plays = events.map(event => {
    const receipt = event.team_id === guest.team.id ? guestPlay : replies[2]
    assert.equal(event.photo_version_id, receipt.photoVersionId)
    assert.equal(event.id, receipt.score.eventId)
    return receipt
  })
  assert.deepEqual(plays[0].score, {eventId: plays[0].score.eventId, lineKeys: ['row_1'], bingoCounts: [1],
    milestones: [1], pointsEarned: 2, bingoCount: 1, bonusPoints: 1, totalPoints: 2})
  assert.deepEqual(plays[1].score, {eventId: plays[1].score.eventId, lineKeys: ['row_1'], bingoCounts: [1],
    milestones: [], pointsEarned: 1, bingoCount: 1, bonusPoints: 0, totalPoints: 1})
  assert.equal((await read(guest)).json().score.totalPoints, guestPlay.score.totalPoints)
  assert.equal((await read(crew)).json().score.totalPoints, replies[2].score.totalPoints)
  const leaderboard = await app.inject({url: base + '/leaderboard', headers: {cookie: guest.cookie}})
  assert.equal(leaderboard.statusCode, 200)
  const [winner, runnerUp] = events[0].team_id === guest.team.id ? [guest.team, crew.team] : [crew.team, guest.team]
  assert.deepEqual(leaderboard.json().standings, [
    {id: winner.id, displayName: winner.displayName, rank: 1, bingoCount: 1, bonusPoints: 1, totalPoints: 2},
    {id: runnerUp.id, displayName: runnerUp.displayName, rank: 2, bingoCount: 1, bonusPoints: 0, totalPoints: 1},
  ])
  const jobs = await queue.query("select key from graphile_worker.jobs where task_identifier = 'process_photo'")
  assert.equal(jobs.rowCount, 8)
  for (const play of plays) assert.equal(jobs.rows.filter(job => job.key === 'process_photo:' + play.photoVersionId).length, 1)

  // Party Guests crosses two through four first. Birthday Crew takes five while the guest photo is staged.
  for (const space of spaces.slice(4, 12)) await play(space)
  await play(spaces[13])
  const staged = await stage(spaces[12])
  for (const space of other.slice(4, 12)) await play(space, crew.cookie)
  const fifth = await play(other[12], crew.cookie)
  assert.deepEqual(fifth.score.milestones, [5])
  const before = (await read()).json().score
  assert.equal(before.bingoCount, 4)
  await queue.query('revoke execute on function jobs_api.enqueue_photo_processing(uuid) from bingo_app')
  try {
    assert.equal((await accept(staged.id)).statusCode, 503)
    assert.deepEqual((await read()).json().score, before)
    assert.deepEqual((await status(staged.id)).json(), {state: 'staged', attemptId: staged.id})
  } finally {
    await queue.query('grant execute on function jobs_api.enqueue_photo_processing(uuid) to bingo_app')
  }
  const jump = (await accept(staged.id)).json()
  const bonuses = guestPlay.score.bonusPoints + 4
  assert.deepEqual(jump.score, {eventId: jump.score.eventId, lineKeys: ['column_1', 'diagonal_up'],
    bingoCounts: [5, 6], milestones: [6], pointsEarned: 3, bingoCount: 6, bonusPoints: bonuses, totalPoints: 6 + bonuses})
  assert.deepEqual((await accept(staged.id)).json(), jump)
  assert.equal((await read()).json().score.totalPoints, jump.score.totalPoints)
  const retried = await queue.query('select key from graphile_worker.jobs where key = $1', ['process_photo:' + jump.photoVersionId])
  assert.equal(retried.rowCount, 1)
})

test('host game log distinguishes the game transition from each opening evaluation', async t => {
  const {app, base, pins, guest, join, db, spaces, play, accept, storage, bytes} = await uploadGame(t)
  const crew = await join(fixtureId(2), pins.HOST_PIN)
  const host = crew.controls
  const log = base + '/host/log'
  const readLog = (cookie, etag = '') => app.inject({url: log, headers: {cookie, 'if-none-match': etag}})
  const opening = await readLog(host)
  assert.equal(opening.statusCode, 200)
  assert.equal(opening.headers['cache-control'], 'private, no-store')
  const {entries} = opening.json()
  assert.equal(entries.length, 3)
  assert.deepEqual(entries.map(e => e.type), ['opening', 'opening', 'start'])
  assert.deepEqual(entries.slice(0, 2).map(e => e.team).sort(), ['Birthday Crew', 'Party Guests'])
  assert.equal(entries.find(e => e.team === 'Party Guests').teamId, guest.team.id)
  assert.equal(entries[2].teamId, undefined)
  for (const entry of entries.slice(0, 2)) {
    assert.deepEqual(entry.score, {lineKeys: [], milestones: [], pointsEarned: 0})
  }
  assert.equal(entries[2].hostSessionId, null)
  assert.equal((await readLog(host, opening.headers.etag)).statusCode, 304)
  for (const cookie of [guest.cookie, crew.cookie]) {
    assert.equal((await readLog(cookie, opening.headers.etag)).statusCode, 403)
  }

  await t.test('each accepted photo groups its lines and bonuses or records a late submission', async () => {
    const zero = await play(spaces[1])
    for (const index of [2, 3, 4, 8, 12]) await play(spaces[index])
    const double = await play(spaces[0])
    assert.equal((await accept(double.attemptId)).statusCode, 200)
    await db.updateTable('games').set({ended_at: new Date()}).where('id', '=', fixtureId(1)).execute()
    const late = await play(spaces[5])
    const dashboard = (await app.inject({url: base + '/host/dashboard', headers: {cookie: host}})).json()
    assert.equal(dashboard.phase, 'ended')
    assert.deepEqual(dashboard.counts, {accepted: 8, late: 1, processing: 8, failed: 0, outstanding: 0})
    assert.deepEqual(dashboard.standings[0], {
      id: guest.team.id, displayName: 'Party Guests', rank: 1, bingoCount: 2, bonusPoints: 2, totalPoints: 4,
    })
    const response = await readLog(host, opening.headers.etag)
    assert.equal(response.statusCode, 200)
    const history = response.json().entries
    assert.equal(history.length, 20)
    assert.equal(history.filter(e => e.type === 'upload').length, 8)
    assert.equal(history.filter(e => e.type === 'submission').length, 7)
    assert.deepEqual(history.slice(0, 4).map(e => e.type), ['late', 'upload', 'end', 'submission'])
    assert.equal(history[0].photoVersionId, late.photoVersionId)
    assert.equal(history[0].teamId, guest.team.id)
    assert.equal(history[1].teamId, guest.team.id)
    assert.equal(history[0].score, undefined)
    assert.equal(history[1].team, 'Party Guests')
    assert.deepEqual(history[1].challenge, spaces[5].challenge.title)
    assert.equal(history[2].hostSessionId, null)
    assert.deepEqual(history[3], {
      id: double.photoVersionId, type: 'submission', occurredAt: double.acceptedAt,
      team: 'Party Guests', teamId: guest.team.id, challenge: spaces[0].challenge.title, photoVersionId: double.photoVersionId,
      processingStatus: 'pending', score: {lineKeys: ['row_1', 'column_1'], milestones: [1, 2], pointsEarned: 4},
    })
    assert.deepEqual(history.find(e => e.photoVersionId === zero.photoVersionId).score,
      {lineKeys: [], milestones: [], pointsEarned: 0})
  })

  await t.test('only an active host of this game can retrieve the accepted preview', async () => {
    const photo = await play(spaces[6])
    const mediaPath = '/host/log/photos/' + photo.photoVersionId
    const preview = (cookie, path = base) => app.inject({url: path + mediaPath, headers: {cookie}})
    assert.equal((await preview(host)).statusCode, 404)
    const key = 'renditions/' + photo.photoVersionId + '/thumbnail.jpg'
    const jpeg = await sharp(bytes).jpeg().toBuffer()
    await storage.writeObject(key, jpeg, 'image/jpeg')
    await db.updateTable('photo_versions').set({thumbnail_object_key: key, processing_status: 'ready'})
      .where('id', '=', photo.photoVersionId).execute()
    const grant = await preview(host)
    assert.equal(grant.statusCode, 200)
    assert.equal(grant.headers['cache-control'], 'private, no-store')
    assert.deepEqual(Buffer.from(await (await fetch(grant.json().url)).arrayBuffer()), jpeg)
    assert.equal((await preview(crew.cookie)).statusCode, 403)
    assert.equal((await preview(guest.cookie)).statusCode, 403)

    const otherGame = randomUUID()
    const otherBase = '/api/games/' + otherGame
    await prepareLocalGame(db, pins.PARTY_GUESTS_PIN, otherGame)
    const otherTeams = (await app.inject({url: otherBase + '/teams'})).json().teams
    const otherCrew = otherTeams.find(team => team.displayName === 'Birthday Crew')
    const joined = await app.inject({method: 'POST', url: otherBase + '/teams/' + otherCrew.id + '/join',
      payload: {pin: pins.HOST_PIN}})
    const otherHost = joined.cookies.map(c => c.name + '=' + c.value).join('; ')
    assert.equal((await preview(otherHost, otherBase)).statusCode, 404)
    assert.deepEqual((await app.inject({url: otherBase + '/host/log', headers: {cookie: otherHost}})).json().entries, [])
    assert.equal((await preview(otherHost)).statusCode, 401)
    assert.equal((await readLog(otherHost, '*')).statusCode, 401)
    assert.equal((await app.inject({url: base + '/host/dashboard',
      headers: {cookie: otherHost, 'if-none-match': '*'}})).statusCode, 401)

    await db.updateTable('host_sessions').set({expires_at: new Date(0)}).where('team_session_id', '=', crew.sessionId).execute()
    assert.equal((await preview(host)).statusCode, 403)
    assert.equal((await readLog(host, '*')).statusCode, 403)
    assert.equal((await app.inject({url: base + '/host/dashboard',
      headers: {cookie: host, 'if-none-match': '*'}})).statusCode, 403)
  })
})

test('host sign-out and PIN re-entry preserve the team’s photos, scores and staged upload', async t => {
  const {app, base, join, pins, read, play, stage, accept} = await uploadGame(t)
  const phone = await join(fixtureId(2), pins.HOST_PIN)
  const spaces = (await read(phone)).json().spaces
  for (const space of spaces.slice(0, 4)) await play(space, phone.cookie)
  const pending = await stage(spaces[4], phone.cookie)
  const before = (await read(phone)).json()
  assert.equal(before.score.totalPoints, 2)
  const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: phone.controls}})
  assert.equal(signedOut.statusCode, 200)
  assert.deepEqual((await read(phone)).json(), before)
  const renewed = await app.inject({method: 'POST', url: base + '/host/session', headers: {cookie: phone.cookie},
    payload: {pin: pins.HOST_PIN}})
  assert.equal(renewed.statusCode, 200)
  assert.deepEqual((await read(phone)).json(), before)
  assert.equal((await accept(pending.id, phone.cookie)).statusCode, 200)
  assert.ok((await read(phone)).json().spaces[4].currentPhotoVersionId)
})
