import type { Kysely } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import type { DB } from '../database/types.js'
import { boardLines } from '../boards/geometry.js'

export async function readGameLog(db: Kysely<DB>, gameId: string) {
  const plays = db.selectFrom('scoring_events as e')
    .innerJoin('teams as t', 't.id', 'e.team_id')
    .where('e.game_id', '=', gameId)
    .select(['e.id', 'e.event_type', 'e.photo_version_id', 'e.occurred_at', 't.display_name as team'])
    .select(eb => [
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
    .select(['a.id', 'a.created_at', 't.display_name as team', 'c.title_en', 'c.title_es',
      'v.id as photoVersionId', 'v.accepted_at', 'v.processing_status', 'v.is_scoring_eligible'])
    .select(eb => jsonArrayFrom(eb.selectFrom('photo_processing_events as p')
      .whereRef('p.photo_version_id', '=', 'v.id')
      .select(['p.id', 'p.event_type', 'p.occurred_at'])
      .orderBy('p.occurred_at', 'desc').orderBy('p.id')).as('processing'))
    .orderBy('a.created_at', 'desc').orderBy('a.id')

  // One snapshot keeps uploads and their awards together even during acceptance.
  const game = await db.selectFrom('games').where('id', '=', gameId)
    .select(['started_at', 'started_by_host_session_id', 'ended_at', 'ended_by_host_session_id',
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
      team: play.team, occurredAt: new Date(play.occurred_at).toISOString(), score,
    })
  }

  for (const attempt of game.attempts) {
    const {team, photoVersionId} = attempt
    const challenge = {en: attempt.title_en, es: attempt.title_es}
    if (photoVersionId && attempt.accepted_at) {
      const photo = {team, challenge, photoVersionId, processingStatus: attempt.processing_status}
      for (const event of attempt.processing) entries.push({
        ...photo, id: event.id, type: event.event_type, occurredAt: new Date(event.occurred_at).toISOString(),
      })
      entries.push({
        ...photo, id: photoVersionId, type: attempt.is_scoring_eligible ? 'submission' : 'late',
        occurredAt: new Date(attempt.accepted_at).toISOString(), score: scores.get(photoVersionId),
      })
    }
    entries.push({
      id: 'upload-' + attempt.id, type: 'upload', occurredAt: new Date(attempt.created_at).toISOString(), team, challenge,
    })
  }

  if (game.started_at) entries.push({
    id: 'start', type: 'start', occurredAt: game.started_at.toISOString(), hostSessionId: game.started_by_host_session_id,
  })
  if (game.ended_at) entries.push({
    id: 'end', type: 'end', occurredAt: game.ended_at.toISOString(), hostSessionId: game.ended_by_host_session_id,
  })
  return entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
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
