import assert from 'node:assert/strict'
import { test } from 'node:test'
import pg from 'pg'
import { Migrator } from 'kysely/migration'
import { connectDatabase } from '../server/src/database/connect.ts'
import * as gamePool from '../server/src/database/migrations/001_game_pool.ts'
import * as boardsMigration from '../server/src/database/migrations/002_boards.ts'
import { verifyBoardIssuance } from './verify-board-issuance.mjs'
import { disposableProject } from './disposable-project.mts'

test('database commands migrate and seed an isolated game', async (t) => {
  const { run, settings: readSettings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  const settings = readSettings('services.env')
  const db = new pg.Client({ connectionString: settings.DATABASE_URL })
  await db.connect()
  try {
    const query = async (sql, params = []) => (await db.query(sql, params)).rows
    await t.test('board and team-session migrations preserve an existing game, team and issued space', async () => {
      const owner = connectDatabase(settings.MIGRATION_DATABASE_URL)
      try {
        const previous = new Migrator({
          db: owner, migrationTableSchema: 'bingo_migrations',
          provider: { getMigrations: async () => ({ '001_game_pool': gamePool, '002_boards': boardsMigration }) },
        })
        const initial = await previous.migrateTo('001_game_pool')
        if (initial.error) throw initial.error
        const [game] = await query("insert into games (name, started_at, ended_at) values ('Our family party', now(), now()) returning *")
        const [team] = await query("insert into teams (game_id, display_name) values ($1, 'Cousins') returning *", [game.id])
        const upgraded = await previous.migrateToLatest()
        if (upgraded.error) throw upgraded.error
        assert.deepEqual(await query('select * from teams'), [team])
        assert.deepEqual(await query('select * from boards'), [])
        const [board] = await query('insert into boards (team_id) values ($1) returning *', [team.id])
        const [space] = await query('insert into board_spaces (board_id, position) values ($1, 1) returning *', [board.id])
        const [duplicate] = await query("insert into teams (game_id, display_name) values ($1, ' COUSINS ') returning *", [game.id])
        assert.throws(() => run('local:migrate', 'pipe'), error => error.stderr.toString().includes('Resolve duplicate team names'))
        assert.deepEqual(await query('select * from teams where id = $1', [duplicate.id]), [duplicate])
        await query('delete from teams where id = $1', [duplicate.id])
        run('local:migrate')
        assert.deepEqual(await query('select * from teams'), [{ ...team, pin_hash: null, pin_ciphertext: null }])
        await assert.rejects(query("insert into teams (game_id, display_name) values ($1, ' COUSINS ')", [game.id]), {code: '23505'})
        assert.deepEqual(await query('select * from games'), [{
          ...game, is_current: false, host_team_competes: true, started_by_host_session_id: null, ended_by_host_session_id: null,
        }])
        await assert.rejects(query('update games set started_at = null'), {code: '23514'})
        await assert.rejects(query("update games set ended_at = started_at - interval '1 second'"), {code: '23514'})
        await assert.rejects(query('update games set ended_by_host_session_id = gen_random_uuid()'), {code: '23503'})
        assert.deepEqual(await query('select * from boards'), [board])
        assert.deepEqual(await query('select * from board_spaces'), [{...space, current_photo_version_id: null}])
        await db.query('delete from board_spaces where id = $1', [space.id])
        await db.query('delete from boards where id = $1', [board.id])
        await db.query('delete from scoring_events where team_id = $1', [team.id])
        await db.query('delete from teams where id = $1', [team.id])
        await db.query('delete from games where id = $1', [game.id])
      } finally {
        await owner.destroy()
      }
    })
    run('local:migrate')
    assert.deepEqual(await query('select count(*)::int as games from games'), [{ games: 0 }])
    assert.deepEqual((await query("select table_name from information_schema.tables where table_schema = 'public' order by table_name")).map(row => row.table_name), [
      'bingo_lines', 'board_spaces', 'boards', 'categories', 'challenge_categories', 'challenges', 'game_categories', 'game_challenge_categories',
      'game_challenge_exclusions', 'game_challenges', 'games', 'host_sessions', 'milestone_bonuses',
      'photo_processing_events', 'photo_upload_attempts', 'photo_versions',
      'scoring_events', 'team_sessions', 'teams',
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
    const openings = () => query(`select e.id, t.display_name, e.event_type, e.sequence_number,
      e.occurred_at = g.started_at as at_start,
      array(select line_key from bingo_lines where scoring_event_id = e.id) as lines,
      array(select bingo_count from milestone_bonuses where scoring_event_id = e.id) as bonuses
      from scoring_events e join games g on g.id = e.game_id join teams t on t.id = e.team_id
      order by e.sequence_number`)
    const start = await openings()
    assert.deepEqual(start.map(e => [e.display_name, e.event_type, e.sequence_number, e.at_start, e.lines, e.bonuses]), [
      ['Birthday Crew', 'game_start', 1, true, [], []],
      ['Party Guests', 'game_start', 2, true, [], []],
    ])
    const initial = await snapshot()
    run('local:seed')
    assert.deepEqual(await snapshot(), initial)
    assert.deepEqual(await openings(), start)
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
    await t.test('explicit fixture setup restores missing board spaces and preserves surviving IDs and assignments', async () => {
      const readSpaces = () => query('select * from board_spaces order by board_id, position')
      // One fixture board has locally exchanged challenges at positions 3 and 5.
      const [third, fifth] = await query(`select id, game_challenge_id from board_spaces
        where board_id = (select id from boards order by id limit 1) and position in (3, 5) order by position`)
      await db.query('update board_spaces set game_challenge_id = $1 where id = $2', [third.game_challenge_id, fifth.id])
      await db.query('update board_spaces set game_challenge_id = $1 where id = $2', [fifth.game_challenge_id, third.id])
      const before = await readSpaces()
      await db.query('delete from board_spaces where position in (3, 12)')
      run('local:seed')
      const after = await readSpaces()
      const survivors = rows => rows.filter(row => row.position !== 3 && row.position !== 12)
      assert.deepEqual(survivors(after), survivors(before))
      const assignments = rows => rows.map(({ board_id, position, game_challenge_id }) => ({ board_id, position, game_challenge_id }))
      assert.deepEqual(assignments(after), assignments(before))
    })
    await t.test('fixture repair draws from the team’s current game', async () => {
      const [team] = await query("select id from teams where display_name = 'Party Guests'")
      const [game] = await query("insert into games (name, started_at) values ('Second party', now()) returning id")
      const [challenge] = await query(`insert into game_challenges
        (game_id, challenge_id, title_en, title_es, description_en, description_es, artwork_key, is_required, is_guest_dependent)
        select $1, id, title_en, title_es, description_en, description_es, artwork_key, true, is_guest_dependent
        from challenges where title_en = 'Camera crew' returning id`, [game.id])
      await db.query('delete from board_spaces where board_id in (select id from boards where team_id = $1)', [team.id])
      await db.query('delete from boards where team_id = $1', [team.id])
      // Discard the zero-point evaluation along with this team's old fixture board.
      await db.query('delete from scoring_events where team_id = $1', [team.id])
      await db.query('update teams set game_id = $1 where id = $2', [game.id, team.id])
      run('local:seed')
      const removed = await query('delete from board_spaces where game_challenge_id = $1 returning board_id, position', [challenge.id])
      assert.equal(removed.length, 1)
      run('local:seed')
      assert.deepEqual(await query('select board_id, position from board_spaces where game_challenge_id = $1', [challenge.id]), removed)
    })
    await verifyBoardIssuance(t, db, settings)
  } finally {
    await db.end()
  }
})
