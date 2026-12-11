import { jsonArrayFrom, jsonBuildObject, jsonObjectFrom } from 'kysely/helpers/postgres'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { boardLines, boardPositions } from './geometry.js'

function shuffle<T>(values: T[], random: () => number) {
  for (let end = values.length - 1; end > 0; end--) {
    const draw = Math.floor(random() * (end + 1))
    const previous = values[end]!
    values[end] = values[draw]!
    values[draw] = previous
  }
  return values
}

function arrangeSpaces(challenges: string[], random: () => number): (string | null)[] {
  shuffle(challenges, random)
  if (challenges.length >= 16) return challenges

  const candidates = shuffle([...boardPositions], random)
  const free = new Set<number>()
  const freeCount = 16 - challenges.length

  // Try each subset at most once. For 13 or more Free spaces every layout has a bingo.
  function placeFreeSpaces(start: number): boolean {
    const remaining = freeCount - free.size
    if (remaining === 0) return true
    for (let index = start; index <= candidates.length - remaining; index++) {
      const position = candidates[index]!
      free.add(position)
      if ((freeCount >= 13 || !boardLines.some(line => line.positions.every(p => free.has(p)))) &&
          placeFreeSpaces(index + 1)) return true
      free.delete(position)
    }
    return false
  }

  placeFreeSpaces(0)
  return boardPositions.map(position => free.has(position) ? null : challenges.pop()!)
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
  const spaces = db.selectFrom('board_spaces as s')
    .leftJoin('photo_versions as v', 'v.id', 's.current_photo_version_id')
    .select(['v.is_scoring_eligible as isScoringEligible', 'v.processing_status as processingStatus', 's.id', 's.position', 's.current_photo_version_id as currentPhotoVersionId'])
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
    .where('s.board_id', '=', boardId).orderBy('s.position')

  // Use one snapshot for the board and both award sets. Joining the awards together multiplies points.
  const game = await db.selectFrom('boards as b')
    .innerJoin('teams as t', 't.id', 'b.team_id')
    .innerJoin('games as g', 'g.id', 't.game_id')
    .select(['g.started_at', 'g.ended_at'])
    .select(eb => [
      jsonArrayFrom(spaces).as('spaces'),
      jsonArrayFrom(eb.selectFrom('scoring_events as e').innerJoin('bingo_lines as l', 'l.scoring_event_id', 'e.id')
        .whereRef('e.game_id', '=', 'g.id').whereRef('e.team_id', '=', 't.id').select('l.line_key')).as('lines'),
      eb.selectFrom('scoring_events as e').innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id')
        .whereRef('e.game_id', '=', 'g.id').whereRef('e.team_id', '=', 't.id')
        .select(eb => eb.fn.countAll().as('count')).as('bonuses'),
    ])
    .where('b.id', '=', boardId).executeTakeFirst()
  if (!game?.spaces.length) return null
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  const lines = boardLines.filter(line => game.lines.some(award => award.line_key === line.key))
  const bonusPoints = Number(game.bonuses)
  const score = {lineKeys: lines.map(line => line.key), bingoCount: lines.length, bonusPoints, totalPoints: lines.length + bonusPoints}
  return {boardId, phase, score, spaces: game.spaces.map(space => ({
    ...space, bingoLineKeys: lines.filter(line => line.positions.includes(space.position)).map(line => line.key),
  }))}
}
