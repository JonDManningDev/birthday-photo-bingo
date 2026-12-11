import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'

export async function beginPhotoUpload(db: Kysely<DB>, session: {boardId: string, sessionId: string},
  boardSpaceId: string, attemptId: string) {
  return db.transaction().execute(async tx => {
    const space = await tx.selectFrom('board_spaces as s')
      .innerJoin('boards as b', 'b.id', 's.board_id')
      .innerJoin('teams as t', 't.id', 'b.team_id')
      .innerJoin('games as g', 'g.id', 't.game_id')
      .select(['s.game_challenge_id', 's.current_photo_version_id', 'g.started_at'])
      .where('s.board_id', '=', session.boardId).where('s.id', '=', boardSpaceId)
      .forShare(['g', 's']).executeTakeFirst()
    if (!space) return {error: 'space_forbidden'} as const
    if (!space.started_at) return {error: 'before_start'} as const
    if (!space.game_challenge_id) return {error: 'free_space'} as const
    if (space.current_photo_version_id) return {state: 'occupied', photoVersionId: space.current_photo_version_id} as const

    await tx.insertInto('photo_upload_attempts').values({
      id: attemptId, board_space_id: boardSpaceId, team_session_id: session.sessionId,
      staging_object_key: 'staging/' + attemptId,
    }).onConflict(c => c.column('id').doNothing()).execute()
    const attempt = await tx.selectFrom('photo_upload_attempts').select('staging_object_key')
      .where('id', '=', attemptId).where('board_space_id', '=', boardSpaceId)
      .where('team_session_id', '=', session.sessionId).executeTakeFirst()
    if (!attempt) return {error: 'attempt_conflict'} as const
    return {state: 'upload_required', attemptId, key: attempt.staging_object_key} as const
  })
}
