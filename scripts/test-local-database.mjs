import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseEnv } from 'node:util'
import pg from 'pg'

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
    run('local:migrate')
    run('local:migrate')
    const query = async (sql) => (await db.query(sql)).rows
    assert.deepEqual(await query('select count(*)::int as games from games'), [{ games: 0 }])
    assert.deepEqual((await query("select table_name from information_schema.tables where table_schema = 'public' order by table_name")).map(row => row.table_name), [
      'categories', 'challenge_categories', 'challenges', 'game_categories', 'game_challenge_categories',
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
    const snapshot = async () => (await query(`select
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
  } finally {
    await db.end()
  }
})
