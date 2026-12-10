import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { Migrator } from 'kysely/migration'
import { connectDatabase } from '../server/src/database/connect.ts'
import * as gamePool from '../server/src/database/migrations/001_game_pool.ts'
import { verifyBoardIssuance } from './verify-board-issuance.mjs'

test('database commands migrate and seed an isolated game', async (t) => {
  const project = 'birthday-photo-bingo-test-' + randomUUID()
  const directory = join('.local', project)
  const env = { ...process.env, BINGO_LOCAL_PROJECT: project, BINGO_POSTGRES_PORT: '0', BINGO_S3_PORT: '0' }
  const run = (script) => execFileSync(process.execPath, [process.env.npm_execpath, 'run', script], { env, stdio: 'inherit' })
  t.after(() => {
    if (existsSync(directory)) {
      execFileSync('docker', ['compose', '-p', project, 'down', '--volumes'], { env, stdio: 'inherit' })
      rmSync(directory, { recursive: true })
    }
  })
  run('local:services')
  const settings = parseEnv(readFileSync(join(directory, 'services.env'), 'utf8'))
  const db = new pg.Client({ connectionString: settings.DATABASE_URL })
  await db.connect()
  try {
    const query = async (sql, params = []) => (await db.query(sql, params)).rows
    await t.test('board migration preserves an existing game and its team', async () => {
      const owner = connectDatabase(settings.MIGRATION_DATABASE_URL)
      try {
        const previous = new Migrator({
          db: owner, migrationTableSchema: 'bingo_migrations',
          provider: { getMigrations: async () => ({ '001_game_pool': gamePool }) },
        })
        const { error } = await previous.migrateToLatest()
        if (error) throw error
      } finally {
        await owner.destroy()
      }
      const [game] = await query("insert into games (name, started_at) values ('Our family party', now()) returning *")
      const [team] = await query("insert into teams (game_id, display_name) values ($1, 'Cousins') returning *", [game.id])
      run('local:migrate')
      assert.deepEqual(await query('select * from teams'), [team])
      assert.deepEqual(await query('select * from games'), [game])
      assert.deepEqual(await query('select * from boards'), [])
      await db.query('delete from teams where id = $1', [team.id])
      await db.query('delete from games where id = $1', [game.id])
    })
    run('local:migrate')
    assert.deepEqual(await query('select count(*)::int as games from games'), [{ games: 0 }])
    assert.deepEqual((await query("select table_name from information_schema.tables where table_schema = 'public' order by table_name")).map(row => row.table_name), [
      'board_spaces', 'boards', 'categories', 'challenge_categories', 'challenges', 'game_categories', 'game_challenge_categories',
      'game_challenge_exclusions', 'game_challenges', 'games', 'teams',
    ])
    await assert.rejects(db.query('create table runtime_ddl (id int)'), { code: '42501' })
    run('local:types:check')
    run('local:seed')
    assert.deepEqual(await query('select name, challenge_pool_target_size, started_at is not null as started, ended_at from games'),
      [{ name: 'Birthday Photo Bingo', challenge_pool_target_size: 16, started: true, ended_at: null }])
    assert.deepEqual(await query('select display_name, is_host_team from teams order by is_host_team desc'), [
      { display_name: 'Birthday Crew', is_host_team: true }, { display_name: 'Party Guests', is_host_team: false },
    ])
    assert.deepEqual(await query('select count(*)::int as selected, count(distinct challenge_id)::int as originals from game_challenges'),
      [{ selected: 16, originals: 16 }])
    assert.deepEqual(await query(`select c.title_es, c.default_required, g.is_required
      from challenges c join game_challenges g on g.challenge_id = c.id where c.title_en = 'Birthday wish'`),
      [{ title_es: 'Un deseo', default_required: true, is_required: false }])
    assert.deepEqual(await query(`select count(*)::int as missing from game_challenges g join challenges c on c.id = g.challenge_id
      where (g.title_en, g.title_es, g.description_en, g.description_es, g.artwork_key, g.is_guest_dependent)
        is distinct from (c.title_en, c.title_es, c.description_en, c.description_es, c.artwork_key, c.is_guest_dependent)
      or not exists (select from game_challenge_categories cc where cc.game_challenge_id = g.id)`), [{ missing: 0 }])
    assert.deepEqual(await query(`select count(*)::int as missing from game_categories g join categories c on c.id = g.category_id
      where (g.name_en, g.name_es, g.chapter_order, g.host_intro_en, g.host_intro_es, g.team_intro_en, g.team_intro_es)
        is distinct from (c.name_en, c.name_es, c.default_chapter_order, c.host_intro_en, c.host_intro_es, c.team_intro_en, c.team_intro_es)`),
      [{ missing: 0 }])
    assert.deepEqual(await query('select count(*)::int as exclusions from game_challenge_exclusions'), [{ exclusions: 1 }])
    const boards = await query(`select t.display_name, count(s.id)::int as spaces,
      count(distinct s.game_challenge_id)::int as challenges,
      array_agg(s.position order by s.position) as positions
      from teams t join boards b on b.team_id = t.id join board_spaces s on s.board_id = b.id
      group by t.display_name order by t.display_name`)
    const positions = Array.from({ length: 16 }, (_, index) => index + 1)
    assert.deepEqual(boards, [
      { display_name: 'Birthday Crew', spaces: 16, challenges: 16, positions },
      { display_name: 'Party Guests', spaces: 16, challenges: 16, positions },
    ])
    assert.deepEqual(await query(`select t.display_name, g.title_en from teams t join boards b on b.team_id = t.id
      join board_spaces s on s.board_id = b.id join game_challenges g on g.id = s.game_challenge_id
      where s.position = 1 order by t.display_name`), [
      { display_name: 'Birthday Crew', title_en: 'High five' }, { display_name: 'Party Guests', title_en: 'Balloon pals' },
    ])
    const snapshot = async () => (await query(`select
      (select jsonb_agg(x order by id) from boards x) as boards,
      (select jsonb_agg(x order by id) from board_spaces x) as spaces,
      (select jsonb_agg(x order by id) from games x) as games,
      (select jsonb_agg(x order by id) from teams x) as teams,
      (select jsonb_agg(x order by id) from challenges x) as library,
      (select jsonb_agg(x order by id) from game_challenges x) as pool,
      (select jsonb_agg(x order by id) from categories x) as categories,
      (select jsonb_agg(x order by id) from game_categories x) as chapters,
      (select jsonb_agg(x order by challenge_id, category_id) from challenge_categories x) as categories_by_challenge,
      (select jsonb_agg(x order by game_challenge_id, game_category_id) from game_challenge_categories x) as chapters_by_challenge,
      (select jsonb_agg(x order by game_id, challenge_id) from game_challenge_exclusions x) as exclusions`))[0]
    const initial = await snapshot()
    run('local:seed')
    assert.deepEqual(await snapshot(), initial)
    await db.query("update game_challenges set title_es = 'Deseo de la familia' where title_en = 'Birthday wish'")
    await db.query("delete from game_challenge_categories where game_challenge_id in (select id from game_challenges where title_en = 'Birthday wish')")
    await db.query('delete from game_challenge_exclusions')
    const edited = await snapshot()
    assert.equal(edited.library.find(c => c.title_en === 'Birthday wish').title_es, 'Un deseo')
    // The excluded library entry can now be removed without disturbing any game-owned record.
    await db.query("delete from challenge_categories where challenge_id in (select id from challenges where title_en = 'Grandparents')")
    await db.query("delete from challenges where title_en = 'Grandparents'")
    run('local:seed')
    assert.deepEqual(await snapshot(), edited)
    await verifyBoardIssuance(t, db, settings)
  } finally {
    await db.end()
  }
})
