import { sql, type Expression, type Kysely } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import type { DB } from '../database/types.js'
import { boardLines } from '../boards/geometry.js'

// Sort on fixed-width UTC instants before converting to the API's millisecond precision.
function instant<T extends Date | null>(column: Expression<T>) {
  return sql<T extends Date ? string : null>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
}

export async function readGameLog(db: Kysely<DB>, gameId: string) {
  const plays = db.selectFrom('scoring_events as e')
    .innerJoin('teams as t', 't.id', 'e.team_id')
    .where('e.game_id', '=', gameId)
    .select(['e.id', 'e.event_type', 'e.photo_version_id', 't.id as teamId', 't.display_name as team'])
    .select(eb => [
      instant(eb.ref('e.occurred_at')).as('occurred_at'),
      jsonArrayFrom(eb.selectFrom('bingo_lines').whereRef('scoring_event_id', '=', 'e.id')
        .select('line_key')).as('lines'),
      jsonArrayFrom(eb.selectFrom('milestone_bonuses').whereRef('scoring_event_id', '=', 'e.id')
        .select('bingo_count').orderBy('bingo_count')).as('bonuses'),
    ]).orderBy('e.sequence_number', 'desc')

  const attempts = db.selectFrom('photo_upload_attempts as a')
    .innerJoin('board_spaces as s', 's.id', 'a.board_space_id')
    .innerJoin('boards as b', 'b.id', 's.board_id')
    .innerJoin('teams as t', 't.id', 'b.team_id')
    .innerJoin('game_challenges as c', 'c.id', 's.game_challenge_id')
    .leftJoin('photo_versions as v', 'v.upload_attempt_id', 'a.id')
    .where('t.game_id', '=', gameId)
    .select(['a.id', 't.id as teamId', 't.display_name as team', 'c.title_en', 'c.title_es',
      'v.id as photoVersionId', 'v.processing_status', 'v.is_scoring_eligible'])
    .select(eb => [
      instant(eb.ref('a.created_at')).as('created_at'),
      instant(eb.ref('v.accepted_at')).as('accepted_at'),
      eb('v.large_object_key', '=', eb.ref('v.source_object_key')).as('thumbnailOnly'),
    ])
    .select(eb => jsonArrayFrom(eb.selectFrom('photo_processing_events as p')
      .whereRef('p.photo_version_id', '=', 'v.id')
      .select(eb => ['p.id', 'p.event_type', instant(eb.ref('p.occurred_at')).as('occurred_at')])
      .orderBy('p.occurred_at', 'desc').orderBy('p.id')).as('processing'))
    .orderBy('a.created_at', 'desc').orderBy('a.id')

  // One snapshot keeps uploads and their awards together even during acceptance.
  const game = await db.selectFrom('games').where('id', '=', gameId)
    .select(eb => [
      instant(eb.ref('started_at')).as('started_at'), 'started_by_host_session_id',
      instant(eb.ref('ended_at')).as('ended_at'), 'ended_by_host_session_id',
      jsonArrayFrom(plays).as('plays'), jsonArrayFrom(attempts).as('attempts')])
    .executeTakeFirstOrThrow()

  const scores = new Map<string, {lineKeys: string[], milestones: number[], pointsEarned: number}>()
  const entries = []
  for (const play of game.plays) {
    const lineKeys = boardLines.filter(line => play.lines.some(l => l.line_key === line.key)).map(line => line.key)
    const milestones = play.bonuses.map(b => b.bingo_count)
    const score = {lineKeys, milestones, pointsEarned: lineKeys.length + milestones.length}
    if (play.photo_version_id) scores.set(play.photo_version_id, score)
    else entries.push({
      id: play.id, type: play.event_type === 'walk_in_start' ? 'walk_in' : 'opening',
      teamId: play.teamId, team: play.team, occurredAt: play.occurred_at, score,
    })
  }

  for (const attempt of game.attempts) {
    const {teamId, team, photoVersionId} = attempt
    const challenge = {en: attempt.title_en, es: attempt.title_es}
    if (photoVersionId && attempt.accepted_at) {
      const photo = {teamId, team, challenge, photoVersionId, processingStatus: attempt.processing_status}
      for (const event of attempt.processing) entries.push({
        ...photo, id: event.id, type: event.event_type, occurredAt: event.occurred_at,
        thumbnailOnly: attempt.thumbnailOnly === true,
      })
      entries.push({
        ...photo, id: photoVersionId, type: attempt.is_scoring_eligible ? 'submission' : 'late',
        occurredAt: attempt.accepted_at, score: scores.get(photoVersionId),
      })
    }
    entries.push({
      id: 'upload-' + attempt.id, type: 'upload', occurredAt: attempt.created_at, teamId, team, challenge,
    })
  }

  if (game.started_at) entries.push({
    id: 'start', type: 'start', occurredAt: game.started_at, hostSessionId: game.started_by_host_session_id,
  })
  if (game.ended_at) entries.push({
    id: 'end', type: 'end', occurredAt: game.ended_at, hostSessionId: game.ended_by_host_session_id,
  })
  return entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .map(entry => ({...entry, occurredAt: new Date(entry.occurredAt).toISOString()}))
}

export async function readLogThumbnail(db: Kysely<DB>, gameId: string, photoVersionId: string) {
  const version = await db.selectFrom('photo_versions as v')
    .innerJoin('board_spaces as s', 's.id', 'v.board_space_id')
    .innerJoin('boards as b', 'b.id', 's.board_id')
    .innerJoin('teams as t', 't.id', 'b.team_id')
    .where('t.game_id', '=', gameId).where('v.id', '=', photoVersionId)
    .where('v.processing_status', '=', 'ready').select('v.thumbnail_object_key').executeTakeFirst()
  return version?.thumbnail_object_key
}
