import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import sharp from 'sharp'
import {ListObjectsV2Command, S3Client} from '@aws-sdk/client-s3'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'
import { disposableProject } from './disposable-project.mts'
import { root } from './local-compose.mts'

async function until(read, label) {
  for (let i = 0; i < 160; i++) {
    const value = await read()
    if (value) return value
    await delay(125)
  }
  assert.fail('Timed out waiting for ' + label)
}

test('Linux photo acceptance, private display and worker recovery', async t => {
  const {env, compose, run, settings, cleanup} = disposableProject()
  const clients = []
  t.after(async () => {
    try { for (const close of clients) await close() }
    finally { cleanup() }
  })
  run('local:setup')
  run('local:media')
  const apiBase = async () => {
    const port = new URL('tcp://' + compose(['port', 'api', '3000']).trim()).port
    const games = 'http://127.0.0.1:' + port + '/api/games/'
    const current = await fetch(games + 'current')
    assert.equal(current.status, 200)
    return games + (await current.json()).id
  }
  let base = await apiBase()
  const request = (path, method = 'GET', cookie = '', body) => fetch(base + path, {method,
    headers: {cookie, ...(body ? {'content-type': 'application/json'} : {})}, body: JSON.stringify(body)})
  const enter = async (path, payload) => {
    const response = await request(path, 'POST', '', payload)
    assert.equal(response.status, 200)
    const cookies = response.headers.getSetCookie().map(c => c.split(';')[0])
    return {...await response.json(), cookie: cookies[0], controls: cookies.join('; ')}
  }
  const crew = await enter('/host/claim', {displayName: 'Birthday Crew', pin: settings('services.env').HOST_PIN})
  const start = await request('/host/start', 'POST', crew.controls, {hostTeamCompetes: true})
  assert.equal(start.status, 200)
  crew.boardId = (await (await request('/session', 'GET', crew.cookie)).json()).boardId
  assert.ok(crew.boardId)
  const guest = await enter('/teams', {displayName: 'Party Guests', pin: '0246', confirmPin: '0246'})
  assert.equal(guest.game.phase, 'playing')
  assert.ok(guest.boardId)
  const board = async () => (await request('/boards/' + guest.boardId, 'GET', guest.cookie)).json()
  const spaces = (await board()).spaces
  const config = {...settings('services.env'), ...settings('storage.env')}
  const host = crew.controls
  async function dashboard() {
    const overview = await request('/host/dashboard', 'GET', host)
    assert.equal(overview.status, 200)
    return overview.json()
  }
  async function photoLog(id) {
    const log = await request('/host/log', 'GET', host)
    assert.equal(log.status, 200)
    return (await log.json()).entries.filter(entry => entry.photoVersionId === id)
  }
  const storage = createObjectStorage(config)
  const queue = new pg.Client({connectionString: config.WORKER_DATABASE_URL})
  await queue.connect()
  clients.push(() => queue.end(), () => storage.close())
  const rendition = (id, kind, team = guest, cookie = guest.cookie) =>
    request('/boards/' + team.boardId + '/photos/' + id + '/' + kind, 'GET', cookie)
  const grants = new Map()
  const accepted = async (space, bytes, cookie = guest.cookie) => {
    const attempt = '/photo-upload-attempts/' + randomUUID()
    const begin = await request(attempt, 'PUT', cookie, {boardSpaceId: spaces[space].id})
    assert.equal(begin.status, 200)
    const {uploadUrl} = await begin.json()
    assert.ok((await fetch(uploadUrl, {method: 'PUT', body: bytes, headers: {'content-type': 'image/jpeg'}})).ok)
    const result = await request(attempt + '/accept', 'POST', cookie)
    assert.equal(result.status, 200)
    const receipt = await result.json()
    grants.set(receipt.attemptId, uploadUrl)
    return receipt
  }
  const waitForStatus = (space, status) => until(async () => (await board()).spaces[space].processingStatus === status, status)
  async function checkJpeg(id, kind, width, height, portrait = false) {
    const grant = await rendition(id, kind)
    assert.equal(grant.status, 200)
    assert.match(grant.headers.get('cache-control'), /private, no-store/)
    const url = new URL((await grant.json()).url)
    assert.equal(url.searchParams.get('X-Amz-Expires'), '300')
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/jpeg')
    assert.equal((await fetch(url.origin + url.pathname)).status, 403)
    const bytes = Buffer.from(await response.arrayBuffer())
    const jpeg = sharp(bytes)
    const metadata = await jpeg.metadata()
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ['jpeg', width, height])
    if (portrait) {
      const {data, info} = await jpeg.raw().toBuffer({resolveWithObject: true})
      assert.ok(data[0] > 180 && data[2] < 60)
      const bottom = (info.height - 1) * info.width * info.channels
      assert.ok(data[bottom] < 60 && data[bottom + 2] > 180)
    }
    return bytes
  }

  const objects = new S3Client({
    endpoint: config.S3_ENDPOINT, region: config.S3_REGION, forcePathStyle: true,
    credentials: {accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY},
  })
  clients.push(() => objects.destroy())
  async function sweep() {
    const {rows: [job]} = await queue.query("select id from graphile_worker.add_job('cleanup_photo_uploads')")
    await until(async () => !(await queue.query('select id from graphile_worker.jobs where id = $1',
      [job.id])).rowCount, 'photo cleanup')
  }
  async function sourceKey(id) {
    const {rows: [version]} = await queue.query('select source_object_key from photo_versions where id = $1', [id])
    return version.source_object_key
  }
  async function checkPermanentPhotos(ids) {
    const listing = await objects.send(new ListObjectsV2Command({Bucket: config.S3_BUCKET}))
    const {rows} = await queue.query('select id, source_object_key from photo_versions')
    assert.deepEqual(rows.map(v => v.id).sort(), ids.sort())
    assert.deepEqual(listing.Contents.map(o => o.Key).sort(),
      rows.flatMap(v => [v.source_object_key, 'renditions/' + v.id + '/thumbnail.jpg']).sort())
  }
  async function portrait(width, height) {
    return sharp({create: {width, height, channels: 3, background: 'red'}})
      .composite([{input: {create: {width, height: height / 2, channels: 3, background: 'blue'}}, left: 0, top: height / 2}])
      .jpeg({quality: 89}).toBuffer()
  }
  const small = await portrait(64, 96)
  const first = await accepted(0, small)
  const firstVersion = first.photoVersionId
  await t.test('only the unchanged gallery JPEG and a proportional thumbnail are kept, with board-scoped grants', async () => {
    await waitForStatus(0, 'ready')
    await checkPermanentPhotos([firstVersion])
    const path = '/photo-upload-attempts/' + first.attemptId
    assert.ok((await fetch(grants.get(first.attemptId), {method: 'PUT', body: 'late replay'})).ok)
    await sweep()
    await checkPermanentPhotos([firstVersion])
    assert.deepEqual(await (await request(path + '/accept', 'POST', guest.cookie)).json(), first)
    for (const cookie of [crew.cookie, guest.cookie]) {
      assert.equal((await request('/host/log', 'GET', cookie)).status, 403)
    }
    const history = await photoLog(firstVersion)
    assert.deepEqual(history.map(e => e.type), ['processing_completed', 'submission'])
    const [completion, submission] = history
    assert.equal(completion.team, 'Party Guests')
    assert.deepEqual(completion.challenge, spaces[0].challenge.title)
    assert.ok(Date.parse(completion.occurredAt) >= Date.parse(submission.occurredAt))
    assert.equal(completion.processingStatus, 'ready')
    assert.equal(completion.score, undefined)
    assert.equal(submission.processingStatus, 'ready')
    for (const kind of ['thumbnail', 'large']) {
      const bytes = await checkJpeg(firstVersion, kind, 64, 96, true)
      if (kind === 'large') assert.deepEqual(bytes, small)
      assert.equal((await rendition(firstVersion, kind, guest, crew.cookie)).status, 403)
      assert.equal((await rendition(firstVersion, kind, crew, crew.cookie)).status, 404)
      assert.equal((await rendition(firstVersion, kind, guest, '')).status, 401)
    }
    assert.equal((await rendition(firstVersion, 'source')).status, 400)
    assert.equal((await fetch(config.S3_ENDPOINT + '/' + config.S3_BUCKET + '/' + await sourceKey(firstVersion))).status, 403)
  })

  await t.test('killing a worker after its thumbnail PUT preserves the gallery and resumes only that job', async () => {
    compose(['stop', 'worker'])
    const jpeg = await portrait(1024, 2048)
    const {photoVersionId: id} = await accepted(1, jpeg)
    const pending = (await board()).spaces[1]
    assert.equal(pending.galleryAvailable, true)
    assert.equal(pending.processingStatus, 'pending')
    assert.deepEqual(await checkJpeg(id, 'large', 1024, 2048, true), jpeg)
    assert.equal((await rendition(id, 'thumbnail')).status, 404)
    assert.equal((await rendition(id, 'large', guest, crew.controls)).status, 403)
    assert.equal((await rendition(id, 'large', crew, crew.controls)).status, 404)
    assert.equal((await rendition(id, 'large', guest, '')).status, 401)
    assert.equal((await request('/host/log/photos/' + id, 'GET', host)).status, 404)

    // Hold the thumbnail PUT response after Garage persists it, before the worker records completion.
    const proxy = `const http = require('node:http')
      http.createServer((req, res) => {
        const upstream = http.request({host: 'garage', port: 3900, path: req.url, headers: req.headers, method: req.method}, r => {
          if (req.method === 'PUT' && req.url.split('?')[0].endsWith('/thumbnail.jpg') && r.statusCode === 200) {
            r.resume()
          } else { res.writeHead(r.statusCode, r.headers); r.pipe(res) }
        })
        upstream.on('error', () => res.destroy()); req.pipe(upstream)
      }).listen(3901, '0.0.0.0')`
    compose(['exec', '-T', '-d', 'api', 'node', '-e', proxy])
    const workerFile = join(root, '.local', env.BINGO_LOCAL_PROJECT, 'worker.env')
    const original = readFileSync(workerFile, 'utf8')
    try {
      writeFileSync(workerFile, original.replace('S3_ENDPOINT=http://garage:3900', 'S3_ENDPOINT=http://api:3901'))
      compose(['up', '-d', '--force-recreate', 'worker'])
      await until(async () => {
        try {return (await storage.readObject('renditions/' + id + '/thumbnail.jpg')).length > 0}
        catch (error) {if (error.name === 'NoSuchKey') return false; throw error}
      }, 'durable thumbnail')
      assert.equal((await board()).spaces[1].processingStatus, 'pending')
      assert.deepEqual((await photoLog(id)).map(e => e.type), ['submission'])
      assert.equal((await rendition(id, 'thumbnail')).status, 404)
      assert.deepEqual(Buffer.from(await storage.readObject(await sourceKey(id))), jpeg)
      const {rows: [job]} = await queue.query('select locked_by from graphile_worker.jobs where key = $1', ['process_photo:' + id])
      assert.ok(job.locked_by)
      compose(['kill', '-s', 'SIGKILL', 'worker'])
      assert.equal(compose(['ps', '--status', 'running', '-q', 'worker']).trim(), '')
      await queue.query('select graphile_worker.force_unlock_workers(array[$1]::text[])', [job.locked_by])
    } finally {
      writeFileSync(workerFile, original)
      compose(['up', '-d', '--force-recreate', 'worker'])
    }
    await waitForStatus(1, 'ready')
    assert.deepEqual((await photoLog(id)).map(e => e.type), ['processing_completed', 'submission'])
    assert.equal((await board()).spaces[1].currentPhotoVersionId, id)
    assert.deepEqual(await checkJpeg(id, 'large', 1024, 2048, true), jpeg)
    await checkJpeg(id, 'thumbnail', 160, 320, true)
    await checkPermanentPhotos([firstVersion, id])
  })

  let repaired
  await t.test('a terminally failed thumbnail recovers from the unchanged gallery with the operator command', async () => {
    const jpeg = await sharp({create: {width: 700, height: 350, channels: 3, background: 'orange'}}).jpeg().toBuffer()
    await accepted(3, jpeg)
    await waitForStatus(3, 'ready')
    compose(['stop', 'worker'])
    const paths = ['/boards/' + guest.boardId, '/leaderboard']
    const tags = await Promise.all(paths.map(async path => {
      const response = await request(path, 'GET', guest.cookie)
      assert.equal(response.status, 200)
      const tag = response.headers.get('etag')
      assert.ok(tag)
      await response.json()
      return tag
    }))
    const receipt = await accepted(2, jpeg)
    const {photoVersionId: id} = receipt
    const retry = async () => (await request('/photo-upload-attempts/' + receipt.attemptId + '/accept', 'POST', guest.cookie)).json()
    assert.equal(receipt.score.pointsEarned, 2)
    const ended = await request('/host/end', 'POST', host)
    assert.equal(ended.status, 200)
    assert.equal((await dashboard()).phase, 'ended')
    assert.deepEqual(await retry(), receipt)
    const initial = await photoLog(id)
    const score = {lineKeys: ['row_1'], bingoCount: 1, bonusPoints: 1, totalPoints: 2}
    const [newBoard, standings] = await Promise.all(paths.map(async (path, i) => {
      const response = await fetch(base + path, {headers: {cookie: guest.cookie, 'If-None-Match': tags[i]}})
      assert.equal(response.status, 200)
      assert.notEqual(response.headers.get('etag'), tags[i])
      return response.json()
    }))
    assert.deepEqual(newBoard.score, score)
    assert.equal(standings.standings[0].id, guest.team.id)
    assert.equal(standings.standings[0].totalPoints, 2)
    await queue.query(`select id from graphile_worker.reschedule_jobs(
      array(select id from graphile_worker.jobs where key = $1), max_attempts := 2::smallint)`, ['process_photo:' + id])
    const workerFile = join(root, '.local', env.BINGO_LOCAL_PROJECT, 'worker.env')
    const original = readFileSync(workerFile, 'utf8')
    try {
      writeFileSync(workerFile, original.replace('S3_ENDPOINT=http://garage:3900', 'S3_ENDPOINT=http://garage:3999'))
      compose(['up', '-d', '--force-recreate', 'worker'])
      await until(async () => (await queue.query(
        'select id from graphile_worker.jobs where key = $1 and attempts = 1 and locked_by is null',
        ['process_photo:' + id])).rowCount, 'first automatic retry')
      assert.deepEqual((await photoLog(id)).map(e => [e.type, e.processingStatus]), [['submission', 'pending']])
      await waitForStatus(2, 'failed')
      assert.equal((await board()).spaces[2].galleryAvailable, true)
      assert.deepEqual(await checkJpeg(id, 'large', 700, 350), jpeg)
      assert.equal((await request('/host/log/photos/' + id, 'GET', host)).status, 404)
      const failedPreview = await dashboard()
      assert.deepEqual(await retry(), receipt)
      assert.deepEqual(failedPreview.counts, {accepted: 4, outstanding: 0, late: 0, failed: 1, processing: 0})
      assert.deepEqual(failedPreview.teams.find(team => team.id === guest.team.id).attention,
        [{challenge: spaces[2].challenge.title, status: 'thumbnail_failed'}])
      assert.equal((await photoLog(id))[0].thumbnailOnly, true)
      assert.deepEqual((await photoLog(id)).map(e => [e.type, e.processingStatus]),
        [['processing_failed', 'failed'], ['submission', 'failed']])
      assert.deepEqual((await board()).score, score)
      assert.equal((await board()).spaces[2].currentPhotoVersionId, id)
      assert.deepEqual(Buffer.from(await storage.readObject(await sourceKey(id))), jpeg)
      assert.equal((await rendition(id, 'thumbnail')).status, 404)
    } finally {
      writeFileSync(workerFile, original)
      compose(['up', '-d', '--force-recreate', 'worker'])
    }
    compose(['stop', 'worker'])
    const failed = await photoLog(id)
    const owner = new pg.Client({connectionString: config.MIGRATION_DATABASE_URL})
    await owner.connect()
    try {
      await owner.query(`alter table photo_processing_events add constraint interrupt_retry
        check (event_type <> 'processing_retried')`)
      assert.throws(() => run('local:retry-photo', 'pipe', id))
      assert.deepEqual(await photoLog(id), failed)
      assert.equal((await board()).spaces[2].processingStatus, 'failed')
      await owner.query('alter table photo_processing_events drop constraint interrupt_retry')
    } finally {
      await owner.end()
    }
    run('local:retry-photo', 'pipe', id)
    const queued = await photoLog(id)
    assert.deepEqual((await dashboard()).counts, {accepted: 4, outstanding: 0, late: 0, failed: 0, processing: 1})
    assert.deepEqual(queued.map(e => e.type), ['processing_retried', 'processing_failed', 'submission'])
    assert.equal((await board()).spaces[2].processingStatus, 'pending')
    assert.deepEqual(await checkJpeg(id, 'large', 700, 350), jpeg)
    assert.throws(() => run('local:retry-photo', 'pipe', id))
    assert.deepEqual(await photoLog(id), queued)
    compose(['start', 'worker'])
    await waitForStatus(2, 'ready')
    const restored = await dashboard()
    assert.deepEqual(await retry(), receipt)
    assert.deepEqual(restored.counts, {accepted: 4, outstanding: 0, late: 0, failed: 0, processing: 0})
    assert.deepEqual(restored.teams.find(team => team.id === guest.team.id).attention, [])
    repaired = await photoLog(id)
    assert.deepEqual(repaired.map(e => e.type),
      ['processing_completed', 'processing_retried', 'processing_failed', 'submission'])
    assert.deepEqual(repaired.slice(1), queued.map(e => ({...e, processingStatus: 'ready'})))
    assert.deepEqual(repaired[2], {...failed[0], processingStatus: 'ready'})
    assert.deepEqual(repaired[3], {...initial[0], processingStatus: 'ready'})
    assert.equal(repaired[3].score.pointsEarned, 2)
    assert.ok(repaired.every((e, i) => !i || Date.parse(e.occurredAt) < Date.parse(repaired[i-1].occurredAt)))
    assert.deepEqual((await board()).score, score)
    assert.equal((await board()).spaces[2].currentPhotoVersionId, id)
    assert.deepEqual(await checkJpeg(id, 'large', 700, 350), jpeg)
    await checkJpeg(id, 'thumbnail', 320, 160)
  })

  await t.test('a late photo finishes after the submitting device leaves without changing final standings', async () => {
    const before = await dashboard()
    const rejoined = await enter('/teams/' + guest.team.id + '/join', {pin: '0246'})
    assert.equal(rejoined.game.phase, 'ended')
    assert.equal(rejoined.boardId, guest.boardId)
    compose(['stop', 'worker'])
    const late = await accepted(4, small, rejoined.cookie)
    assert.equal(late.isScoringEligible, false)
    assert.equal(late.score, null)
    assert.deepEqual(await checkJpeg(late.photoVersionId, 'large', 64, 96, true), small)
    const leave = await request('/session/leave', 'POST', rejoined.cookie, {sessionId: rejoined.sessionId, deleteTeam: false})
    assert.equal(leave.status, 200)
    assert.equal((await request('/boards/' + guest.boardId, 'GET', rejoined.cookie)).status, 401)
    assert.equal((await rendition(late.photoVersionId, 'large', guest, rejoined.cookie)).status, 401)
    compose(['start', 'worker'])
    await waitForStatus(4, 'ready')
    assert.equal((await rendition(late.photoVersionId, 'thumbnail', guest, rejoined.cookie)).status, 401)
    await checkJpeg(late.photoVersionId, 'thumbnail', 64, 96, true)
    const after = await dashboard()
    assert.deepEqual(after.standings, before.standings)
    const log = await (await request('/host/log', 'GET', host)).json()
    assert.deepEqual(log.entries.filter(e => e.type === 'walk_in').map(e => e.teamId), [guest.team.id])
    assert.deepEqual(after.counts, {accepted: 5, outstanding: 0, late: 1, failed: 0, processing: 0})
    assert.deepEqual((await photoLog(late.photoVersionId)).map(e => e.type), ['processing_completed', 'late'])
    await checkPermanentPhotos((await board()).spaces.slice(0, 5).map(s => s.currentPhotoVersionId))
  })

  await t.test('replaying a completed job preserves its history and score', async () => {
    const id = (await board()).spaces[2].currentPhotoVersionId
    await queue.query('select jobs_api.enqueue_photo_processing($1)', [id])
    await until(async () => !(await queue.query('select id from graphile_worker.jobs where key = $1',
      ['process_photo:' + id])).rowCount, 'completed job replay')
    assert.deepEqual(await photoLog(id), repaired)
    assert.equal((await board()).score.totalPoints, 2)
  })

  await t.test('worker can append only supported events and cannot read or edit history', async () => {
    await assert.rejects(queue.query('select id from photo_processing_events'), {code: '42501'})
    await assert.rejects(queue.query('delete from photo_processing_events where false'), {code: '42501'})
    await assert.rejects(queue.query("update photo_processing_events set occurred_at = now() where false"), {code: '42501'})
    await assert.rejects(queue.query(`insert into photo_processing_events (photo_version_id, event_type, occurred_at)
      values ($1, 'processing_completed', now())`, [firstVersion]), {code: '42501'})
    await assert.rejects(queue.query(`insert into photo_processing_events (photo_version_id, event_type)
      values ($1, 'processing_started')`, [firstVersion]), {code: '23514'})
  })

  await t.test('worker cannot read sessions or change an accepted source or board', async () => {
    await assert.rejects(queue.query('select token_hash from team_sessions limit 1'), {code: '42501'})
    await assert.rejects(queue.query('update photo_versions set source_object_key = source_object_key where false'), {code: '42501'})
    await assert.rejects(queue.query('update board_spaces set current_photo_version_id = null where false'), {code: '42501'})
  })

  await t.test('pending legacy originals stay private while the worker generates both upright renditions', async () => {
    const heic = readFileSync(new URL('../server/test/fixtures/portrait-rotation.heic', import.meta.url))
    const png = await sharp({create: {width: 700, height: 350, channels: 3, background: 'orange'}}).png().toBuffer()
    const jpeg = await sharp({create: {width: 2400, height: 1200, channels: 3, background: 'red'}})
      .composite([{input: {create: {width: 1200, height: 1200, channels: 3, background: 'blue'}}, left: 1200, top: 0}])
      .withMetadata({orientation: 6}).jpeg().toBuffer()
    const originals = [
      {space: 5, type: 'image/heic', bytes: heic, large: [64, 96, true], thumbnail: [64, 96, true]},
      {space: 6, type: 'image/png', bytes: png, large: [700, 350], thumbnail: [320, 160]},
      {space: 7, type: 'image/jpeg', bytes: jpeg, large: [1024, 2048, true], thumbnail: [160, 320, true]},
    ]
    const db = new pg.Client({connectionString: config.DATABASE_URL})
    await db.connect()
    compose(['stop', 'worker'])
    try {
      for (const original of originals) {
        const {space, type, bytes} = original
        const attempt = randomUUID()
        const id = randomUUID()
        original.id = id
        await storage.writeObject('source/' + id, bytes, type)
        await db.query(`insert into photo_upload_attempts
          (id, board_space_id, team_session_id, staging_object_key, status) values ($1, $2, $3, $4, 'accepted')`,
          [attempt, spaces[space].id, guest.sessionId, 'staging/' + attempt])
        await db.query(`insert into photo_versions
          (id, upload_attempt_id, board_space_id, source_object_key, source_media_type, source_size_bytes, is_scoring_eligible)
          values ($1, $2, $3, $4, $5, $6, false)`, [id, attempt, spaces[space].id, 'source/' + id, type, bytes.length])
        await db.query('update board_spaces set current_photo_version_id = $1 where id = $2', [id, spaces[space].id])
        await db.query('select jobs_api.enqueue_photo_processing($1)', [id])
        assert.equal((await rendition(id, 'large')).status, 404)
        assert.equal((await board()).spaces[space].galleryAvailable, false)
      }
    } finally {
      await db.end()
      compose(['start', 'worker'])
    }
    await sweep()
    await sweep()
    for (const {space, id, bytes, large, thumbnail} of originals) {
      await waitForStatus(space, 'ready')
      assert.equal((await photoLog(id))[0].thumbnailOnly, false)
      assert.equal((await board()).spaces[space].galleryAvailable, true)
      assert.notDeepEqual(await checkJpeg(id, 'large', ...large), bytes)
      await checkJpeg(id, 'thumbnail', ...thumbnail)
      assert.deepEqual(Buffer.from(await storage.readObject('source/' + id)), bytes)
    }
  })

  await t.test('a superseded job can finish for host history without replacing the current gallery', async () => {
    compose(['stop', 'worker'])
    const {photoVersionId: older} = await accepted(8, small)
    const key = 'process_photo:' + older
    // Arrange an existing replacement while the earlier job is delayed.
    await queue.query(`select graphile_worker.reschedule_jobs(
      array(select id from graphile_worker.jobs where key = $1), run_at := now() + interval '1 hour')`, [key])
    const db = new pg.Client({connectionString: config.DATABASE_URL})
    await db.connect()
    try {
      await db.query('update board_spaces set current_photo_version_id = null where id = $1', [spaces[8].id])
    } finally {
      await db.end()
    }
    const jpeg = await portrait(480, 640)
    const {photoVersionId: current} = await accepted(8, jpeg)
    assert.equal((await rendition(older, 'large')).status, 404)
    compose(['start', 'worker'])
    await waitForStatus(8, 'ready')
    await queue.query(`select graphile_worker.reschedule_jobs(
      array(select id from graphile_worker.jobs where key = $1), run_at := now())`, [key])
    await until(async () => (await photoLog(older))[0].type === 'processing_completed', 'superseded thumbnail')
    await sweep()
    await sweep()
    assert.deepEqual(Buffer.from(await storage.readObject(await sourceKey(older))), small)
    assert.equal((await board()).spaces[8].currentPhotoVersionId, current)
    assert.deepEqual(await checkJpeg(current, 'large', 480, 640, true), jpeg)
    await checkJpeg(current, 'thumbnail', 240, 320, true)
    for (const kind of ['thumbnail', 'large']) assert.equal((await rendition(older, kind)).status, 404)
    const history = await request('/host/log/photos/' + older, 'GET', host)
    assert.equal(history.status, 200)
    const historical = await fetch((await history.json()).url)
    assert.equal((await sharp(Buffer.from(await historical.arrayBuffer())).metadata()).height, 96)
  })

  await t.test('ordinary shutdown and setup preserve the session, board, current version and previews', async () => {
    await queue.end()
    run('local:down')
    run('local:setup')
    run('local:media')
    base = await apiBase()
    const saved = await board()
    assert.equal(saved.phase, 'ended')
    assert.equal(saved.spaces[4].isScoringEligible, false)
    assert.deepEqual(await photoLog(saved.spaces[2].currentPhotoVersionId), repaired)
    assert.equal(saved.sessionId, guest.sessionId)
    assert.deepEqual(saved.score, {lineKeys: ['row_1'], bingoCount: 1, bonusPoints: 1, totalPoints: 2})
    assert.equal(saved.boardId, guest.boardId)
    assert.equal(saved.spaces[0].currentPhotoVersionId, firstVersion)
    assert.equal(saved.spaces[0].processingStatus, 'ready')
    await checkJpeg(firstVersion, 'large', 64, 96, true)
    await checkJpeg(firstVersion, 'thumbnail', 64, 96, true)
  })
})
