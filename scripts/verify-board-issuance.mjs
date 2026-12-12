import assert from 'node:assert/strict'
import pg from 'pg'
import { issueBoard, startGame } from '../server/src/boards/service.ts'
import { connectDatabase } from '../server/src/database/connect.ts'

export async function verifyBoardIssuance(t, client, settings) {
  const db = connectDatabase(settings.DATABASE_URL)
  t.after(() => db.destroy())
  const query = async (sql, args = []) => (await client.query(sql, args)).rows

  async function createGame(count) {
    const [game] = await query("insert into games (name, started_at, challenge_pool_target_size) values ('Walk-in test', now(), $1) returning id", [Math.max(count, 16)])
    const pool = await query(`insert into game_challenges
      (game_id, challenge_id, title_en, title_es, description_en, description_es, artwork_key, is_required, is_guest_dependent)
      select $1, id, title_en, title_es, description_en, description_es, artwork_key, default_required, is_guest_dependent
      from challenges order by id limit $2 returning id, challenge_id, is_required, title_en`, [game.id, count])
    const [team] = await query("insert into teams (game_id, display_name) values ($1, 'Family') returning id", [game.id])
    return { game, team, pool }
  }
  const readSpaces = (boardId) => query('select position, game_challenge_id from board_spaces where board_id = $1 order by position', [boardId])
  const positions = Array.from({ length: 16 }, (_, i) => i + 1)

  await t.test('a team cannot receive a board before its game starts', async () => {
    const [game] = await query("insert into games (name) values ('Not started') returning id")
    const [team] = await query("insert into teams (game_id, display_name) values ($1, 'Early guests') returning id", [game.id])
    await assert.rejects(issueBoard(db, team.id), { message: 'no result' })
    assert.deepEqual(await query('select id from boards where team_id = $1', [team.id]), [])
  })

  await t.test('concurrent and retried board issuance draws from each team’s confirmed copies', async () => {
    const first = await createGame(17)
    const second = await createGame(17)
    const challenge = first.pool.find(c => c.title_en === 'Camera crew')
    await query("update game_challenges set title_en = 'Game one only' where id = $1", [challenge.id])
    for (const { team, pool } of [first, second]) {
      const [board, concurrent] = await Promise.all([issueBoard(db, team.id), issueBoard(db, team.id)])
      assert.equal(concurrent, board)
      assert.equal(await issueBoard(db, team.id), board)
      const spaces = await readSpaces(board)
      assert.deepEqual(spaces.map(s => s.position), positions)
      const draws = new Set(spaces.map(s => s.game_challenge_id))
      assert.equal(draws.size, 16)
      assert.ok([...draws].every(id => pool.some(c => c.id === id)))
      assert.ok(pool.filter(c => c.is_required).every(c => draws.has(c.id)))
    }
    const peer = second.pool.find(c => c.challenge_id === challenge.challenge_id)
    assert.deepEqual(await query(`select a.title_en as library, b.title_en as peer, c.title_en as edited
      from challenges a, game_challenges b, game_challenges c
      where a.id = $1 and b.id = $2 and c.id = $3`, [challenge.challenge_id, peer.id, challenge.id]),
    [{ library: 'Camera crew', peer: 'Camera crew', edited: 'Game one only' }])
  })

  await t.test('initial boards share the first bonus at Start and only the second bingo earns another', async () => {
    const { game, team } = await createGame(16)
    await query('update games set started_at = null where id = $1', [game.id])
    const [other] = await query("insert into teams (game_id, display_name) values ($1, 'Friends') returning id", [game.id])
    // Prepare two saved layouts explicitly. The normal draw avoids bingos with eight Free spaces.
    const first = await issueBoard(db, team.id, Math.random, 'setup')
    const second = await issueBoard(db, other.id, Math.random, 'setup')
    await query('update board_spaces set game_challenge_id = null where board_id = $1 and position <= 8', [first])
    await query('update board_spaces set game_challenge_id = null where board_id = $1 and position in (1,2,3,4,5,6,9,10)', [second])
    await Promise.all([startGame(db, game.id), startGame(db, game.id)])
    assert.equal(await issueBoard(db, team.id), first)
    assert.deepEqual(await query(`select t.display_name, e.event_type, e.occurred_at = g.started_at as at_start,
      array(select line_key from bingo_lines where scoring_event_id = e.id order by line_key) as lines,
      array(select bingo_count from milestone_bonuses where scoring_event_id = e.id order by bingo_count) as bonuses
      from scoring_events e join games g on g.id = e.game_id join teams t on t.id = e.team_id
      where e.game_id = $1 order by t.display_name`, [game.id]), [
      {display_name: 'Family', event_type: 'game_start', at_start: true, lines: ['row_1', 'row_2'], bonuses: [1, 2]},
      {display_name: 'Friends', event_type: 'game_start', at_start: true, lines: ['row_1'], bonuses: [1]},
    ])
  })

  await t.test('walk-ins score once and can claim only open milestones before End', async () => {
    const { team } = await createGame(3)
    const [second, late] = await query(`insert into teams (game_id, display_name)
      select game_id, guest from teams cross join (values ('Second'), ('Late')) guests(guest)
      where id = $1 returning id, game_id`, [team.id])
    // Three ordinary spaces at 1, 15, 16 leave four bingos. At 14, 15, 16 they leave five.
    const [board, duplicate] = await Promise.all([issueBoard(db, team.id, () => 0), issueBoard(db, team.id, () => 0)])
    assert.equal(board, duplicate)
    const next = await issueBoard(db, second.id, () => 0.99)
    await query('update games set ended_at = clock_timestamp() where id = $1', [second.game_id])
    assert.equal(await issueBoard(db, second.id), next)
    assert.equal((await readSpaces(await issueBoard(db, late.id))).length, 16)
    assert.deepEqual(await query(`select team_id, sequence_number, event_type,
      array(select line_key from bingo_lines where scoring_event_id = e.id order by line_key) as lines,
      array(select bingo_count from milestone_bonuses where scoring_event_id = e.id order by bingo_count) as bonuses
      from scoring_events e where game_id = $1 order by sequence_number`, [second.game_id]), [
      {team_id: team.id, sequence_number: 1, event_type: 'walk_in_start',
        lines: ['column_2', 'diagonal_up', 'row_2', 'row_3'], bonuses: [1, 2, 3, 4]},
      {team_id: second.id, sequence_number: 2, event_type: 'walk_in_start',
        lines: ['column_1', 'diagonal_up', 'row_1', 'row_2', 'row_3'], bonuses: [5]},
    ])
  })

  await t.test('Free spaces fill the shortfall and avoid starting bingos whenever possible', async () => {
    const lines = [
      [1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16],
      [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], [4, 8, 12, 16],
      [1, 6, 11, 16], [4, 7, 10, 13],
    ]
    for (let count = 0; count <= 16; count++) {
      const { team, pool } = await createGame(count)
      const spaces = await readSpaces(await issueBoard(db, team.id))
      assert.deepEqual(spaces.map(s => s.position), positions)
      assert.deepEqual(spaces.flatMap(s => s.game_challenge_id ?? []).sort(), pool.map(c => c.id).sort())
      const free = new Set(spaces.filter(s => s.game_challenge_id === null).map(s => s.position))
      assert.equal(free.size, 16 - count)
      assert.equal(lines.some(line => line.every(position => free.has(position))), free.size >= 13)
    }
  })
  await t.test('database enforces one board per team and unique positions within 1–16', async () => {
    const { team } = await createGame(16)
    const board = await issueBoard(db, team.id)
    await assert.rejects(client.query('insert into boards (team_id) values ($1)', [team.id]), { code: '23505' })
    const addSpace = (position) => client.query('insert into board_spaces (board_id, position) values ($1, $2)', [board, position])
    await assert.rejects(addSpace(1), { code: '23505' })
    await assert.rejects(addSpace(0), { code: '23514' })
    await assert.rejects(addSpace(17), { code: '23514' })
  })

  await t.test('a failed space insert rolls back issuance and a retry saves a complete board', async () => {
    const { team } = await createGame(16)
    const owner = new pg.Client({ connectionString: settings.MIGRATION_DATABASE_URL })
    await owner.connect()
    try {
      await owner.query('alter table board_spaces add constraint test_failed_space check (position <> 16) not valid')
      await assert.rejects(issueBoard(db, team.id), { code: '23514', constraint: 'test_failed_space' })
      assert.deepEqual(await query('select id from boards where team_id = $1', [team.id]), [])
      await owner.query('alter table board_spaces drop constraint test_failed_space')
    } finally {
      await owner.end()
    }
    assert.equal((await readSpaces(await issueBoard(db, team.id))).length, 16)
  })
}
