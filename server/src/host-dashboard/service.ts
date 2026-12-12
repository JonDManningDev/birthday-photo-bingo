import {sql, type Kysely} from 'kysely'
import {jsonArrayFrom} from 'kysely/helpers/postgres'
import type {DB} from '../database/types.js'
import {lockHostSession} from '../host-access/policies.js'
import type {HostSession} from '../host-access/types.js'
import {readLeaderboard} from '../leaderboard/service.js'

export async function confirmEnd(db: Kysely<DB>, host: HostSession) {
  return db.transaction().execute(async tx => {
    // Photo acceptance takes the same lock before deciding whether to award credit.
    const game = await tx.selectFrom('games').where('id', '=', host.gameId)
      .select(['started_at', 'ended_at']).forUpdate().executeTakeFirstOrThrow()
    if (!await lockHostSession(tx, host)) return 'host_access_required' as const
    if (!game.started_at) return 'before_start' as const
    if (game.ended_at) return {endedAt: game.ended_at.toISOString()}

    const end = await tx.updateTable('games').where('id', '=', host.gameId)
      .set({ended_at: sql<Date>`clock_timestamp()`, ended_by_host_session_id: host.hostSessionId})
      .returning('ended_at').executeTakeFirstOrThrow()
    return {endedAt: end.ended_at!.toISOString()}
  })
}

const emptyCounts = () => ({accepted: 0, outstanding: 0, processing: 0, failed: 0, late: 0})

export async function readDashboard(db: Kysely<DB>, gameId: string) {
  // Standings, phase and photo totals must agree even when an acceptance commits mid-read.
  return db.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(async tx => {
    const leaderboard = await readLeaderboard(tx, gameId)
    const rows = await tx.selectFrom('teams as t').where('t.game_id', '=', gameId)
      .select(['t.id', 't.display_name as displayName'])
      .select(eb => [
        eb.exists(eb.selectFrom('team_sessions').select('id').whereRef('team_id', '=', 't.id')
          .where('revoked_at', 'is', null).where('expires_at', '>', sql<Date>`current_timestamp`)).as('joined'),
        jsonArrayFrom(eb.selectFrom('boards as b')
          .innerJoin('board_spaces as s', 's.board_id', 'b.id')
          .innerJoin('game_challenges as c', 'c.id', 's.game_challenge_id')
          .innerJoin('photo_upload_attempts as a', 'a.board_space_id', 's.id')
          .leftJoin('photo_versions as v', 'v.upload_attempt_id', 'a.id')
          .whereRef('b.team_id', '=', 't.id')
          // A losing attempt on an occupied space can never be accepted.
          .where(eb => eb.or([eb('v.id', 'is not', null), eb.and([
            eb('s.current_photo_version_id', 'is', null), eb('a.status', '=', 'pending'),
          ])]))
          .select(['c.title_en', 'c.title_es', 'v.processing_status', 'v.is_scoring_eligible'])
          .select(eb => eb('v.large_object_key', 'is not', null).as('galleryAvailable'))
          .orderBy('s.position').orderBy('a.id')).as('uploads'),
      ]).orderBy('t.display_name').orderBy('t.id').execute()
    const counts = emptyCounts()
    const teams = rows.map(({uploads, ...team}) => {
      const competes = leaderboard.standings.some(row => row.id === team.id)
      const teamCounts = emptyCounts()
      const attention = []
      for (const upload of uploads) {
        const challenge = {en: upload.title_en, es: upload.title_es}
        if (upload.processing_status === null) {
          teamCounts.outstanding++
          attention.push({challenge, status: 'outstanding'})
          continue
        }
        teamCounts.accepted++
        if (!upload.is_scoring_eligible) teamCounts.late++
        if (upload.processing_status === 'ready') continue
        const status = upload.processing_status === 'failed' ? 'failed' : 'processing'
        teamCounts[status]++
        attention.push({challenge, status: status === 'failed' && upload.galleryAvailable ? 'thumbnail_failed' : status})
      }
      counts.accepted += teamCounts.accepted
      counts.outstanding += teamCounts.outstanding
      counts.processing += teamCounts.processing
      counts.failed += teamCounts.failed
      counts.late += teamCounts.late
      return {...team, competes, counts: teamCounts, attention}
    })
    return {...leaderboard, teams, counts}
  })
}
