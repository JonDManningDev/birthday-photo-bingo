import { jsonBuildObject, jsonObjectFrom } from 'kysely/helpers/postgres'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'

function shuffle<T>(values: T[], random: () => number) {
  for (let end = values.length - 1; end > 0; end--) {
    const draw = Math.floor(random() * (end + 1))
    const previous = values[end]!
    values[end] = values[draw]!
    values[draw] = previous
  }
  return values
}

const positions = Array.from({ length: 16 }, (_, index) => index)
const lines = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
  [0, 5, 10, 15], [3, 6, 9, 12],
]

function arrangeSpaces(challenges: string[], random: () => number): (string | null)[] {
  shuffle(challenges, random)
  if (challenges.length >= 16) return challenges

  const candidates = shuffle([...positions], random)
  const free = new Set<number>()
  const freeCount = 16 - challenges.length

  // Try each subset at most once. For 13 or more Free spaces every layout has a bingo.
  function placeFreeSpaces(start: number): boolean {
    const remaining = freeCount - free.size
    if (remaining === 0) return true
    for (let index = start; index <= candidates.length - remaining; index++) {
      const position = candidates[index]!
      free.add(position)
      if ((freeCount >= 13 || !lines.some(line => line.every(p => free.has(p)))) &&
          placeFreeSpaces(index + 1)) return true
      free.delete(position)
    }
    return false
  }

  placeFreeSpaces(0)
  return positions.map(position => free.has(position) ? null : challenges.pop()!)
}

export async function issueBoard(db: Kysely<DB>, teamId: string, random = Math.random) {
  return db.transaction().execute(async tx => {
    const team = await tx.selectFrom('teams')
      .innerJoin('games', 'games.id', 'teams.game_id')
      .where('teams.id', '=', teamId).where('games.started_at', 'is not', null)
      .select('teams.game_id').forUpdate('teams').executeTakeFirstOrThrow()
    const existing = await tx.selectFrom('boards').where('team_id', '=', teamId)
      .select('id').executeTakeFirst()
    if (existing) return existing.id

    const spaces = await drawBoardSpaces(tx, team.game_id, random)
    const board = await tx.insertInto('boards').values({ team_id: teamId })
      .returning('id').executeTakeFirstOrThrow()
    await tx.insertInto('board_spaces').values(spaces.map(space => ({ board_id: board.id, ...space }))).execute()
    return board.id
  })
}

export async function drawBoardSpaces(db: Kysely<DB>, gameId: string, random: () => number) {
  const pool = await db.selectFrom('game_challenges').where('game_id', '=', gameId)
    .select(['id', 'is_required']).orderBy('id').execute()
  const required = pool.filter(c => c.is_required).map(c => c.id)
  const optional = shuffle(pool.filter(c => !c.is_required).map(c => c.id), random)
  const challenges = [...required, ...optional.slice(0, 16 - required.length)]
  return arrangeSpaces(challenges, random).map((challenge, index) => ({
    position: index + 1, game_challenge_id: challenge,
  }))
}

export async function readBoard(db: Kysely<DB>, boardId: string, sessionId: string) {
  const rows = await db.selectFrom('board_spaces as s')
    .innerJoin('boards as b', 'b.id', 's.board_id')
    .innerJoin('teams as t', 't.id', 'b.team_id')
    .innerJoin('games as g', 'g.id', 't.game_id')
    .leftJoin('photo_versions as v', 'v.id', 's.current_photo_version_id')
    .select(['v.is_scoring_eligible as isScoringEligible', 'v.processing_status as processingStatus', 's.id', 's.position', 's.current_photo_version_id as currentPhotoVersionId', 'g.started_at', 'g.ended_at'])
    .select(eb => eb.selectFrom('photo_upload_attempts as a')
      .select('a.id').whereRef('a.board_space_id', '=', 's.id')
      .where('a.team_session_id', '=', sessionId).where('a.status', '=', 'pending')
      .where('s.current_photo_version_id', 'is', null).orderBy('a.created_at', 'desc').orderBy('a.id').limit(1)
      .as('pendingAttemptId'))
    .select(eb => jsonObjectFrom(
      eb.selectFrom('game_challenges as c').whereRef('c.id', '=', 's.game_challenge_id')
        .select(['c.artwork_key as artworkKey'])
        .select(eb => [
          jsonBuildObject({en: eb.ref('c.title_en'), es: eb.ref('c.title_es')}).as('title'),
          jsonBuildObject({en: eb.ref('c.description_en'), es: eb.ref('c.description_es')}).as('description'),
        ]),
    ).as('challenge'))
    .where('s.board_id', '=', boardId).orderBy('s.position').execute()
  const game = rows[0]
  if (!game) return null
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  return {boardId, phase, spaces: rows.map(row => ({
    id: row.id, pendingAttemptId: row.pendingAttemptId, position: row.position, challenge: row.challenge, currentPhotoVersionId: row.currentPhotoVersionId,
    isScoringEligible: row.isScoringEligible, processingStatus: row.processingStatus,
  }))}
}
