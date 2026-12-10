import assert from 'node:assert/strict'
import pg from 'pg'
import { issueBoard } from '../server/src/boards/service.ts'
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
    return { team, pool }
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
