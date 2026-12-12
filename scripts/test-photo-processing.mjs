import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import sharp from 'sharp'
import { fixtureId } from '../server/src/database/fixture.ts'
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
  const apiBase = () => {
    const port = new URL('tcp://' + compose(['port', 'api', '3000']).trim()).port
    return 'http://127.0.0.1:' + port + '/api/games/' + fixtureId(1)
  }
  let base = apiBase()
  const request = (path, method = 'GET', cookie = '', body) => fetch(base + path, {method,
    headers: {cookie, ...(body ? {'content-type': 'application/json'} : {})}, body: JSON.stringify(body)})
  const pins = settings('team-pins.env')
  const joinTeam = async (id, pin) => {
    const response = await request('/teams/' + id + '/join', 'POST', '', {pin})
    assert.equal(response.status, 200)
    return {...await response.json(), cookie: response.headers.get('set-cookie').split(';')[0]}
  }
  const guest = await joinTeam(fixtureId(3), pins.PARTY_GUESTS_PIN)
  const crew = await joinTeam(fixtureId(2), pins.BIRTHDAY_CREW_PIN)
  const board = async () => (await request('/boards/' + guest.boardId, 'GET', guest.cookie)).json()
  const spaces = (await board()).spaces
  const config = {...settings('services.env'), ...settings('storage.env')}
  const storage = createObjectStorage(config)
  const queue = new pg.Client({connectionString: config.WORKER_DATABASE_URL})
  await queue.connect()
  clients.push(() => queue.end(), () => storage.close())
  const rendition = (id, kind, team = guest, cookie = guest.cookie) =>
    request('/boards/' + team.boardId + '/photos/' + id + '/' + kind, 'GET', cookie)
  const accepted = async (space, bytes) => {
    const attempt = '/photo-upload-attempts/' + randomUUID()
    const begin = await request(attempt, 'PUT', guest.cookie, {boardSpaceId: spaces[space].id})
    assert.equal(begin.status, 200)
    assert.ok((await fetch((await begin.json()).uploadUrl, {method: 'PUT', body: bytes})).ok)
    const result = await request(attempt + '/accept', 'POST', guest.cookie)
    assert.equal(result.status, 200)
    return (await result.json()).photoVersionId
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
    const jpeg = sharp(Buffer.from(await response.arrayBuffer()))
    const metadata = await jpeg.metadata()
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ['jpeg', width, height])
    if (portrait) {
      const {data, info} = await jpeg.raw().toBuffer({resolveWithObject: true})
      assert.ok(data[0] > 180 && data[2] < 60)
      const bottom = (info.height - 1) * info.width * info.channels
      assert.ok(data[bottom] < 60 && data[bottom + 2] > 180)
    }
  }

  const heic = readFileSync(new URL('../server/test/fixtures/portrait-rotation.heic', import.meta.url))
  const firstVersion = await accepted(0, heic)
  await t.test('HEVC rotation, no upscaling and board-scoped grants', async () => {
    await waitForStatus(0, 'ready')
    for (const kind of ['thumbnail', 'large']) {
      await checkJpeg(firstVersion, kind, 64, 96, true)
      assert.equal((await rendition(firstVersion, kind, guest, crew.cookie)).status, 403)
      assert.equal((await rendition(firstVersion, kind, crew, crew.cookie)).status, 404)
      assert.equal((await rendition(firstVersion, kind, guest, '')).status, 401)
    }
    assert.equal((await rendition(firstVersion, 'source')).status, 400)
    assert.equal((await fetch(config.S3_ENDPOINT + '/' + config.S3_BUCKET + '/source/' + firstVersion)).status, 403)
  })

  await t.test('JPEG EXIF rotation and bounded dimensions survive a worker killed between rendition writes', async () => {
    compose(['stop', 'worker'])
    const blue = await sharp({create: {width: 1200, height: 1200, channels: 3, background: 'blue'}}).png().toBuffer()
    const jpeg = await sharp({create: {width: 2400, height: 1200, channels: 3, background: 'red'}})
      .composite([{input: blue, left: 1200, top: 0}]).withMetadata({orientation: 6}).jpeg().toBuffer()
    const id = await accepted(1, jpeg)

    // Hold the first successful rendition PUT response inside this disposable network.
    // Garage persists the large JPEG while the real worker is waiting to generate the thumbnail.
    const proxy = `const http = require('node:http')
      http.createServer((req, res) => {
        const upstream = http.request({host: 'garage', port: 3900, path: req.url, headers: req.headers, method: req.method}, r => {
          if (req.method === 'PUT' && req.url.split('?')[0].endsWith('/large.jpg') && r.statusCode === 200) {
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
        try {return (await storage.readObject('renditions/' + id + '/large.jpg')).length > 0}
        catch (error) {if (error.name === 'NoSuchKey') return false; throw error}
      }, 'durable large JPEG')
      assert.equal((await board()).spaces[1].processingStatus, 'pending')
      assert.equal((await rendition(id, 'large')).status, 404)
      await assert.rejects(storage.readObject('renditions/' + id + '/thumbnail.jpg'), {name: 'NoSuchKey'})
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
    assert.equal((await board()).spaces[1].currentPhotoVersionId, id)
    await checkJpeg(id, 'large', 1024, 2048, true)
    await checkJpeg(id, 'thumbnail', 160, 320, true)
  })

  await t.test('a terminally failed PNG preview recovers from its original bytes with the operator command', async () => {
    const png = await sharp({create: {width: 700, height: 350, channels: 3, background: 'orange'}}).png().toBuffer()
    await accepted(3, png)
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
    const id = await accepted(2, png)
    const score = {lineKeys: ['row_1'], bingoCount: 1, bonusPoints: 1, totalPoints: 2}
    const [newBoard, standings] = await Promise.all(paths.map(async (path, i) => {
      const response = await fetch(base + path, {headers: {cookie: guest.cookie, 'If-None-Match': tags[i]}})
      assert.equal(response.status, 200)
      assert.notEqual(response.headers.get('etag'), tags[i])
      return response.json()
    }))
    assert.deepEqual(newBoard.score, score)
    assert.equal(standings.standings[0].id, fixtureId(3))
    assert.equal(standings.standings[0].totalPoints, 2)
    await queue.query(`select id from graphile_worker.reschedule_jobs(
      array(select id from graphile_worker.jobs where key = $1), max_attempts := 1::smallint)`, ['process_photo:' + id])
    const workerFile = join(root, '.local', env.BINGO_LOCAL_PROJECT, 'worker.env')
    const original = readFileSync(workerFile, 'utf8')
    try {
      writeFileSync(workerFile, original.replace('S3_ENDPOINT=http://garage:3900', 'S3_ENDPOINT=http://garage:3999'))
      compose(['up', '-d', '--force-recreate', 'worker'])
      await waitForStatus(2, 'failed')
      assert.deepEqual((await board()).score, score)
      assert.equal((await board()).spaces[2].currentPhotoVersionId, id)
      assert.deepEqual(Buffer.from(await storage.readObject('source/' + id)), png)
      assert.equal((await rendition(id, 'thumbnail')).status, 404)
    } finally {
      writeFileSync(workerFile, original)
      compose(['up', '-d', '--force-recreate', 'worker'])
    }
    execFileSync(process.execPath, ['scripts/local-retry-photo.mjs', id], {env, stdio: 'inherit'})
    await waitForStatus(2, 'ready')
    assert.deepEqual((await board()).score, score)
    assert.equal((await board()).spaces[2].currentPhotoVersionId, id)
    await checkJpeg(id, 'large', 700, 350)
    await checkJpeg(id, 'thumbnail', 320, 160)
  })

  await t.test('worker cannot read sessions or change an accepted source or board', async () => {
    await assert.rejects(queue.query('select token_hash from team_sessions limit 1'), {code: '42501'})
    await assert.rejects(queue.query('update photo_versions set source_object_key = source_object_key where false'), {code: '42501'})
    await assert.rejects(queue.query('update board_spaces set current_photo_version_id = null where false'), {code: '42501'})
  })

  await t.test('ordinary shutdown and setup preserve the session, board, current version and previews', async () => {
    await queue.end()
    run('local:down')
    run('local:setup')
    run('local:media')
    base = apiBase()
    const saved = await board()
    assert.equal(saved.sessionId, guest.sessionId)
    assert.deepEqual(saved.score, {lineKeys: ['row_1'], bingoCount: 1, bonusPoints: 1, totalPoints: 2})
    assert.equal(saved.boardId, guest.boardId)
    assert.equal(saved.spaces[0].currentPhotoVersionId, firstVersion)
    assert.equal(saved.spaces[0].processingStatus, 'ready')
    await checkJpeg(firstVersion, 'large', 64, 96, true)
    await checkJpeg(firstVersion, 'thumbnail', 64, 96, true)
  })
})
