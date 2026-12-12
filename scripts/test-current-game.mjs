import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {test} from 'node:test'
import {createApp} from '../server/src/app.ts'
import {issueBoard, startGame} from '../server/src/boards/service.ts'
import {hashPin} from '../server/src/team-access/pin.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

async function runTogether(env, command) {
  const run = () => promisify(execFile)(process.execPath, [process.env.npm_execpath, 'run', command], {env})
  const attempts = await Promise.allSettled([run(), run()])
  for (const result of attempts) if (result.status === 'rejected') throw result.reason
}

test('party setup creates a single waiting game with bilingual challenges and no teams', async t => {
  const {run, env, settings, cleanup} = disposableProject()
  t.after(cleanup)
  await runTogether(env, 'local:setup')
  let db = connectDatabase(settings('services.env').DATABASE_URL)
  t.after(() => db.destroy())
  const games = await db.selectFrom('games').selectAll().execute()
  assert.equal(games.length, 1)
  assert.equal(games[0].started_at, null)
  assert.equal(games[0].ended_at, null)
  assert.equal(games[0].is_current, true)
  for (const table of ['teams', 'boards', 'scoring_events']) {
    assert.deepEqual(await db.selectFrom(table).select('id').execute(), [])
  }
  const library = await db.selectFrom('challenges').select(['title_en', 'title_es']).execute()
  assert.equal(library.length, 17)
  assert.ok(library.every(c => c.title_en && c.title_es))
  const pool = await db.selectFrom('game_challenges as c')
    .innerJoin('game_challenge_categories as a', 'a.game_challenge_id', 'c.id')
    .innerJoin('game_categories as k', 'k.id', 'a.game_category_id')
    .where('c.game_id', '=', games[0].id).where('k.game_id', '=', games[0].id)
    .select('c.challenge_id').distinct().execute()
  assert.equal(pool.length, 16)

  await t.test('setup and service restarts preserve the current membership, pool, board and opening score through End', async () => {
    const gameId = games[0].id
    const team = await db.insertInto('teams').values({
      game_id: gameId, display_name: 'Cousins', pin_hash: await hashPin('0425'),
    }).returning('id').executeTakeFirstOrThrow()
    const base = '/api/games/' + gameId
    let app = createApp(db, undefined, undefined, settings('services.env'))
    t.after(() => app.close())
    const joined = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/join', payload: {pin: '0425'}})
    assert.equal(joined.statusCode, 200)
    const headers = {cookie: joined.headers['set-cookie'].split(';')[0]}
    const restore = async (phase, boardId) => {
      if (phase === 'ended') run('local:party', 'pipe')
      else {
        await app.close()
        await db.destroy()
        run('local:down', 'pipe')
        run('local:setup', 'pipe')
        db = connectDatabase(settings('services.env').DATABASE_URL)
        app = createApp(db, undefined, undefined, settings('services.env'))
      }
      assert.deepEqual((await app.inject({url: '/api/games/current'})).json(), {id: gameId})
      const session = await app.inject({url: base + '/session', headers})
      assert.deepEqual(session.json(), {...joined.json(), boardId, game: {id: gameId, phase}})
    }
    const poolBeforeStart = await db.selectFrom('game_challenges').selectAll().orderBy('id').execute()
    await restore('before_start', null)
    assert.deepEqual(await db.selectFrom('game_challenges').selectAll().orderBy('id').execute(), poolBeforeStart)
    const revealed = await app.inject({method: 'POST', url: base + '/teams/' + team.id + '/reveal-pin',
      headers, payload: {sessionId: joined.json().sessionId}})
    assert.equal(revealed.statusCode, 200)
    assert.ok(revealed.json().pin === '0425')
    const boardId = await issueBoard(db, team.id, Math.random, 'setup')
    await startGame(db, gameId)
    const snapshot = () => Promise.all(['boards', 'board_spaces', 'scoring_events', 'game_challenges', 'game_categories']
      .map(table => db.selectFrom(table).selectAll().orderBy('id').execute()))
    const before = await snapshot()
    await restore('playing', boardId)
    assert.deepEqual(await snapshot(), before)
    await db.updateTable('games').set({ended_at: new Date()}).where('id', '=', gameId).execute()
    await restore('ended', boardId)
    assert.deepEqual(await snapshot(), before)
  })
})

test('a historical fixture never supplies the current game while party setup is incomplete', async t => {
  const {run, env, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db, undefined, undefined, settings('services.env'))
  t.after(async () => { await app.close(); await db.destroy() })
  const read = () => app.inject({url: '/api/games/current'})
  const missing = await read()
  assert.equal(missing.statusCode, 503)
  assert.deepEqual(missing.json(), {code: 'party_not_ready', requestId: missing.json().requestId})
  assert.ok(missing.json().requestId)
  await db.updateTable('challenges').set({is_active: false}).where('title_en', '=', 'Birthday wish').execute()
  assert.throws(() => run('local:party', 'pipe'), error => error.stderr.toString().includes('16 active challenges'))
  assert.equal((await read()).statusCode, 503)
  assert.equal((await db.selectFrom('games').select('id').execute()).length, 1)
  await db.updateTable('challenges').set({is_active: true}).where('title_en', '=', 'Birthday wish').execute()
  await runTogether(env, 'local:party')
  assert.equal((await db.selectFrom('games').select('id').execute()).length, 2)
  await assert.rejects(db.insertInto('games').values({name: 'Another', is_current: true}).execute(), {code: '23505'})
  const current = await db.selectFrom('games').where('is_current', '=', true).select('id').executeTakeFirstOrThrow()
  const result = await read()
  assert.equal(result.statusCode, 200)
  assert.equal(result.headers['cache-control'], 'private, no-store')
  assert.deepEqual(result.json(), current)
  assert.equal((await app.inject({url: '/api/games/current?game=historical'})).statusCode, 400)
  assert.deepEqual((await app.inject({url: '/api/games/' + current.id + '/teams'})).json(), {
    teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true,
  })
})
