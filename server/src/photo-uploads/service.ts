import { randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import { boardLines } from '../boards/geometry.js'
import { claimedMilestones, insertAwards, nextSequenceNumber, scorePlay } from '../scoring/service.js'
import { verifyPhoto, type PhotoLimits } from './verify-photo.js'
import { PhotoTooLarge, type createObjectStorage } from '../storage/object-storage.js'
import type { DB } from '../database/types.js'

type Session = {boardId: string, sessionId: string, team: {id: string}}

function lockActiveSession(db: Kysely<DB>, sessionId: string) {
  return db.selectFrom('team_sessions').select('id').where('id', '=', sessionId)
    .where('revoked_at', 'is', null).where('expires_at', '>', sql<Date>`clock_timestamp()`).forShare().executeTakeFirst()
}

export async function beginPhotoUpload(db: Kysely<DB>, session: Session, gameId: string,
  boardSpaceId: string, attemptId: string) {
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').select('started_at').where('id', '=', gameId).forShare().executeTakeFirstOrThrow()
    const space = await tx.selectFrom('board_spaces').select(['game_challenge_id', 'current_photo_version_id'])
      .where('board_id', '=', session.boardId).where('id', '=', boardSpaceId).forShare().executeTakeFirst()
    if (!await lockActiveSession(tx, session.sessionId)) return {error: 'session_expired'} as const
    if (!space) return {error: 'space_forbidden'} as const
    if (!game.started_at) return {error: 'before_start'} as const
    if (!space.game_challenge_id) return {error: 'free_space'} as const
    if (space.current_photo_version_id) {
      const receipt = await readAcceptedReceipt(tx, attemptId, session)
      if (receipt?.boardSpaceId === boardSpaceId) return receipt
      return {state: 'occupied', photoVersionId: space.current_photo_version_id} as const
    }

    const attempt = await tx.insertInto('photo_upload_attempts').values({
      id: attemptId, board_space_id: boardSpaceId, team_session_id: session.sessionId,
      staging_object_key: 'staging/' + attemptId,
    }).onConflict(c => c.column('id').doUpdateSet({last_activity_at: sql<Date>`clock_timestamp()`, status: 'pending'})
      .where('photo_upload_attempts.board_space_id', '=', boardSpaceId)
      .where('photo_upload_attempts.team_session_id', '=', session.sessionId))
      .returning('staging_object_key').executeTakeFirst()
    if (!attempt) return {error: 'attempt_conflict'} as const
    return {state: 'upload_required', attemptId, key: attempt.staging_object_key} as const
  })
}

async function readAcceptedReceipt(db: Kysely<DB>, attemptId: string, session: Session) {
  const version = await db.selectFrom('photo_versions as v')
    .innerJoin('photo_upload_attempts as a', 'a.id', 'v.upload_attempt_id')
    .leftJoin('scoring_events as e', 'e.photo_version_id', 'v.id')
    .select('e.id as eventId')
    // Bound both award sets by the original event. Later plays cannot change this receipt.
    .select(eb => [
      jsonArrayFrom(eb.selectFrom('scoring_events as play')
        .innerJoin('bingo_lines as l', 'l.scoring_event_id', 'play.id')
        .whereRef('play.team_id', '=', 'e.team_id').whereRef('play.sequence_number', '<=', 'e.sequence_number')
        .select(['play.id', 'l.line_key'])).as('lines'),
      jsonArrayFrom(eb.selectFrom('scoring_events as play')
        .innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'play.id')
        .whereRef('play.team_id', '=', 'e.team_id').whereRef('play.sequence_number', '<=', 'e.sequence_number')
        .select(['play.id', 'm.bingo_count']).orderBy('m.bingo_count')).as('bonuses'),
    ])
    .where('a.team_session_id', '=', session.sessionId).where('a.id', '=', attemptId)
    .select(['v.id as photoVersionId', 'v.board_space_id as boardSpaceId', 'v.upload_attempt_id as attemptId',
      'v.accepted_at as acceptedAt', 'v.is_scoring_eligible as isScoringEligible']).executeTakeFirst()
  if (!version) return
  const {eventId, lines, bonuses, ...photo} = version
  const lineKeys = boardLines.filter(line => lines.some(l => l.id === eventId && l.line_key === line.key)).map(line => line.key)
  const milestones = bonuses.filter(b => b.id === eventId).map(b => b.bingo_count)
  const score = eventId ? {
    eventId, lineKeys, milestones,
    bingoCounts: lineKeys.map((_, index) => lines.length - lineKeys.length + index + 1),
    pointsEarned: lineKeys.length + milestones.length,
    bingoCount: lines.length, bonusPoints: bonuses.length, totalPoints: lines.length + bonuses.length,
  } : null
  return {state: 'accepted' as const, ...photo, acceptedAt: version.acceptedAt.toISOString(), score}
}

// Serialize recovery with expiry before reading bytes or reporting them to the phone.
function resumeAttempt(db: Kysely<DB>, session: Session, attemptId: string) {
  return db.updateTable('photo_upload_attempts as a').from('board_spaces as s')
    .set({last_activity_at: sql<Date>`clock_timestamp()`}).whereRef('s.id', '=', 'a.board_space_id')
    .where('a.id', '=', attemptId).where('a.team_session_id', '=', session.sessionId)
    .where('s.board_id', '=', session.boardId)
    .returning(['a.staging_object_key', 'a.board_space_id', 's.current_photo_version_id']).executeTakeFirst()
}

export async function readPhotoUpload(db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
  session: Session, attemptId: string) {
  const attempt = await resumeAttempt(db, session, attemptId)
  if (!attempt) return null
  if (attempt.current_photo_version_id) {
    return await readAcceptedReceipt(db, attemptId, session) ?? {state: 'occupied', photoVersionId: attempt.current_photo_version_id} as const
  }
  const staged = await storage.hasObject(attempt.staging_object_key)
  return {state: staged ? 'staged' : 'upload_required', attemptId} as const
}

export async function acceptPhotoUpload(db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
  limits: PhotoLimits, session: Session, gameId: string, attemptId: string) {
  const receipt = await readAcceptedReceipt(db, attemptId, session)
  if (receipt) return receipt
  const attempt = await resumeAttempt(db, session, attemptId)
  if (!attempt) return {error: 'attempt_not_found'} as const
  if (attempt.current_photo_version_id) {
    return await readAcceptedReceipt(db, attemptId, session) ?? {state: 'occupied', photoVersionId: attempt.current_photo_version_id} as const
  }

  let staged
  try {
    staged = await storage.readStagedPhoto(attempt.staging_object_key, limits.maxBytes)
  } catch (error) {
    if (error instanceof PhotoTooLarge) return {error: 'image_too_large'} as const
    if (error instanceof Error && error.name === 'NoSuchKey') {
      // A concurrent acceptance can remove staging after the first lookup.
      const current = await db.selectFrom('board_spaces').where('id', '=', attempt.board_space_id)
        .select('current_photo_version_id').executeTakeFirstOrThrow()
      if (current.current_photo_version_id) {
        return await readAcceptedReceipt(db, attemptId, session) ?? {state: 'occupied', photoVersionId: current.current_photo_version_id} as const
      }
      return {error: 'upload_missing'} as const
    }
    throw error
  }
  const {bytes, contentType} = staged
  const verified = await verifyPhoto(bytes, contentType, limits.maxEdge)
  if ('error' in verified) return verified
  const versionId = randomUUID()
  const sourceKey = 'gallery/' + attempt.staging_object_key.slice('staging/'.length) + '/' + versionId + '.jpg'
  await storage.writeObject(sourceKey, bytes, verified.mediaType)

  try {
    const result = await db.transaction().execute(async tx => {
      const game = await tx.selectFrom('games').where('id', '=', gameId)
        .select(['started_at', 'ended_at']).forUpdate().executeTakeFirstOrThrow()
      const space = await tx.selectFrom('board_spaces').where('board_id', '=', session.boardId)
        .where('id', '=', attempt.board_space_id).select(['id', 'current_photo_version_id', 'game_challenge_id'])
        .forUpdate().executeTakeFirstOrThrow()
      if (!await lockActiveSession(tx, session.sessionId)) return {error: 'session_expired'} as const
      if (space.current_photo_version_id) {
        return await readAcceptedReceipt(tx, attemptId, session) ?? {state: 'occupied', photoVersionId: space.current_photo_version_id} as const
      }
      if (!game.started_at) return {error: 'before_start'} as const
      if (!space.game_challenge_id) return {error: 'free_space'} as const
      // Expiry retires this staging key and every candidate written under its generation.
      const accepted = await tx.updateTable('photo_upload_attempts').set({status: 'accepted', failure_code: null})
        .where('id', '=', attemptId).where('staging_object_key', '=', attempt.staging_object_key).executeTakeFirst()
      if (!accepted.numUpdatedRows) return {error: 'upload_missing'} as const
      await tx.insertInto('photo_versions').values({
        id: versionId, upload_attempt_id: attemptId, board_space_id: space.id, source_object_key: sourceKey,
        large_object_key: sourceKey, source_size_bytes: bytes.byteLength, source_media_type: verified.mediaType,
        accepted_at: sql<Date>`clock_timestamp()`, is_scoring_eligible: !game.ended_at,
      }).execute()
      await tx.updateTable('board_spaces').set({current_photo_version_id: versionId}).where('id', '=', space.id).execute()
      if (!game.ended_at) {
        const event = await tx.insertInto('scoring_events').values({
          game_id: gameId, team_id: session.team.id, event_type: 'submission', photo_version_id: versionId,
          sequence_number: await nextSequenceNumber(tx, gameId),
          occurred_at: tx.selectFrom('photo_versions').select('accepted_at').where('id', '=', versionId),
        }).returning('id').executeTakeFirstOrThrow()
        const completed = await tx.selectFrom('board_spaces as s')
          .leftJoin('photo_versions as v', 'v.id', 's.current_photo_version_id')
          .where('s.board_id', '=', session.boardId)
          .where(eb => eb.or([eb('s.game_challenge_id', 'is', null), eb('v.is_scoring_eligible', '=', true)]))
          .select('s.position').execute()
        const previous = await tx.selectFrom('scoring_events as e')
          .innerJoin('bingo_lines as l', 'l.scoring_event_id', 'e.id')
          .where('e.team_id', '=', session.team.id).select('l.line_key').execute()
        const awards = scorePlay(new Set(completed.map(s => s.position)), new Set(previous.map(l => l.line_key)),
          await claimedMilestones(tx, gameId))
        await insertAwards(tx, event.id, awards)
      }
      await sql`select jobs_api.enqueue_photo_processing(${versionId}::uuid)`.execute(tx)
      return (await readAcceptedReceipt(tx, attemptId, session))!
    })
    // Cleanup is independent of the committed receipt. The worker retries failed deletions.
    if ('photoVersionId' in result) await storage.deleteObject(attempt.staging_object_key).catch(() => {})
    if (!('photoVersionId' in result) || result.photoVersionId !== versionId) await storage.deleteObject(sourceKey).catch(() => {})
    return result
  } catch (error) {
    // A connection loss during COMMIT can hide a successful acceptance. Wait for its
    // space lock before deciding whether the private candidate is safe to remove.
    const installed = await db.transaction().execute(async tx => {
      await tx.selectFrom('board_spaces').where('id', '=', attempt.board_space_id).select('id').forUpdate().execute()
      return tx.selectFrom('photo_versions').where('id', '=', versionId).select('id').executeTakeFirst()
    })
    if (!installed) await storage.deleteObject(sourceKey).catch(() => {})
    throw error
  }
}
