import { jsonArrayFrom, jsonBuildObject, jsonObjectFrom } from 'kysely/helpers/postgres'
import { sql, type Kysely, type Transaction } from 'kysely'
import { claimedMilestones, insertAwards, nextSequenceNumber, scorePlay } from '../scoring/service.js'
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
  if (challenges.length >= boardPositions.length) return challenges

  const candidates = shuffle([...boardPositions], random)
  const free = new Set<number>()
  const freeCount = boardPositions.length - challenges.length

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

// Setup can resume after a partial board draw. Publish Start and all initial evaluations together.
export async function startGame(db: Kysely<DB>, gameId: string) {
  await db.transaction().execute(async tx => {
    const started = await tx.updateTable('games').set({started_at: sql<Date>`clock_timestamp()`})
      .where('id', '=', gameId).where('started_at', 'is', null).returning('id').executeTakeFirst()
    if (!started) return

    await evaluateOpenings(tx, gameId)
  })
}

export async function evaluateOpenings(tx: Transaction<DB>, gameId: string) {
  const openings = await tx.insertInto('scoring_events')
    .columns(['game_id', 'team_id', 'event_type', 'sequence_number', 'occurred_at'])
    .expression(tx.selectFrom('teams as t').innerJoin('games as g', 'g.id', 't.game_id')
      .innerJoin('boards as b', 'b.team_id', 't.id')
      .where('g.id', '=', gameId)
      .where(eb => eb.or([eb('t.is_host_team', '=', false), eb('g.host_team_competes', '=', true)]))
      .select(eb => ['t.game_id', 't.id as team_id', eb.val('game_start').as('event_type'),
        sql<number>`row_number() over (order by t.id)`.as('sequence_number'),
        eb.ref('g.started_at').$notNull().as('occurred_at')]))
    .returning(['id', 'team_id']).execute()
  const free = await tx.selectFrom('board_spaces as s').innerJoin('boards as b', 'b.id', 's.board_id')
    .innerJoin('teams as t', 't.id', 'b.team_id').where('t.game_id', '=', gameId)
    .where('s.game_challenge_id', 'is', null).select(['b.team_id', 's.position']).execute()
  // Every team competes at the same instant, before any milestone has been claimed.
  for (const event of openings) {
    const positions = free.filter(s => s.team_id === event.team_id).map(s => s.position)
    await insertAwards(tx, event.id, scorePlay(new Set(positions), new Set(), new Set()))
  }
}

export async function issueBoard(db: Kysely<DB>, teamId: string, random = Math.random, mode: 'setup' | 'walk_in' = 'walk_in') {
  return db.transaction().execute(async tx => {
    const team = await tx.selectFrom('teams')
      .innerJoin('games', 'games.id', 'teams.game_id')
      .where('teams.id', '=', teamId)
      .where(eb => eb.or([eb('teams.is_host_team', '=', false), eb('games.host_team_competes', '=', true)]))
      .$if(mode === 'walk_in', query => query.where('games.started_at', 'is not', null))
      .select(['teams.game_id', 'games.started_at', 'games.ended_at']).forUpdate('games').executeTakeFirstOrThrow()
    const existing = await tx.selectFrom('boards').where('team_id', '=', teamId)
      .select('id').executeTakeFirst()
    if (existing) return existing.id

    if (team.started_at && !team.ended_at) return issueWalkInBoard(tx, team.game_id, teamId, random)
    const {board} = await drawBoard(tx, team.game_id, teamId, random)
    return board.id
  })
}

// The caller holds the game lock and has confirmed play is still open.
export async function issueWalkInBoard(tx: Transaction<DB>, gameId: string, teamId: string, random = Math.random) {
  const {board, spaces} = await drawBoard(tx, gameId, teamId, random)
  const free = new Set(spaces.filter(s => s.game_challenge_id === null).map(s => s.position))
  const awards = scorePlay(free, new Set(), await claimedMilestones(tx, gameId))
  const event = await tx.insertInto('scoring_events').values({
    game_id: gameId, team_id: teamId, event_type: 'walk_in_start',
    sequence_number: await nextSequenceNumber(tx, gameId),
    occurred_at: tx.selectFrom('boards').select('generated_at').where('id', '=', board.id),
  }).returning('id').executeTakeFirstOrThrow()
  await insertAwards(tx, event.id, awards)
  return board.id
}

export async function drawBoard(tx: Transaction<DB>, gameId: string, teamId: string, random = Math.random) {
  const spaces = await drawBoardSpaces(tx, gameId, random)
  const board = await tx.insertInto('boards').values({ team_id: teamId, generated_at: sql<Date>`clock_timestamp()` })
    .returning('id').executeTakeFirstOrThrow()
  await tx.insertInto('board_spaces').values(spaces.map(space => ({ board_id: board.id, ...space }))).execute()
  return {board, spaces}
}

export async function drawBoardSpaces(db: Kysely<DB>, gameId: string, random: () => number) {
  const pool = await db.selectFrom('game_challenges').where('game_id', '=', gameId)
    .select(['id', 'is_required']).orderBy('id').execute()
  const required = pool.filter(c => c.is_required).map(c => c.id)
  const optional = shuffle(pool.filter(c => !c.is_required).map(c => c.id), random)
  const challenges = [...required, ...optional.slice(0, boardPositions.length - required.length)]
  return arrangeSpaces(challenges, random).map((challenge, index) => ({
    position: boardPositions[index]!, game_challenge_id: challenge,
  }))
}

export async function readBoard(db: Kysely<DB>, boardId: string, sessionId: string) {
  const spaces = db.selectFrom('board_spaces as s')
    .leftJoin('photo_versions as v', 'v.id', 's.current_photo_version_id')
    .select(['v.is_scoring_eligible as isScoringEligible', 'v.processing_status as processingStatus', 's.id', 's.position', 's.current_photo_version_id as currentPhotoVersionId'])
    .select(eb => eb('v.large_object_key', 'is not', null).as('galleryAvailable'))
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
        .whereRef('e.game_id', '=', 'g.id').whereRef('e.team_id', '=', 't.id').select(['l.line_key', 'e.event_type'])).as('lines'),
      jsonArrayFrom(eb.selectFrom('scoring_events as e').innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id')
        .whereRef('e.game_id', '=', 'g.id').whereRef('e.team_id', '=', 't.id').select('e.event_type')).as('bonuses'),
    ])
    .where('b.id', '=', boardId).executeTakeFirst()
  if (!game?.spaces.length) return null
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  const lines = boardLines.filter(line => game.lines.some(award => award.line_key === line.key))
  const bonusPoints = game.bonuses.length
  const startingBingos = game.lines.filter(line => line.event_type !== 'submission').length
  const openingScore = startingBingos ? {
    bingoCount: startingBingos, bonusPoints: game.bonuses.filter(bonus => bonus.event_type !== 'submission').length,
  } : undefined
  const score = {lineKeys: lines.map(line => line.key), bingoCount: lines.length, bonusPoints, totalPoints: lines.length + bonusPoints}
  return {boardId, phase, score, openingScore, spaces: game.spaces.map(space => ({
    ...space, bingoLineKeys: lines.filter(line => line.positions.includes(space.position)).map(line => line.key),
  }))}
}
