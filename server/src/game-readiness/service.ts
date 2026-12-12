import {sql, type Kysely} from 'kysely'
import {drawBoard, evaluateOpenings} from '../boards/service.js'
import {jsonArrayFrom, jsonObjectFrom} from 'kysely/helpers/postgres'
import {lockHostSession} from '../host-access/policies.js'
import type {HostSession} from '../host-access/types.js'
import {boardPositions} from '../boards/geometry.js'
import type {DB} from '../database/types.js'

export async function readReadiness(db: Kysely<DB>, gameId: string) {
  const game = await db.selectFrom('games as g').where('g.id', '=', gameId)
    .select(['g.started_at', 'g.ended_at', 'g.host_team_competes as hostTeamCompetes',
      'g.challenge_pool_target_size as targetSize'])
    .select(eb => [
      jsonArrayFrom(eb.selectFrom('teams as t').whereRef('t.game_id', '=', 'g.id')
        .select(['t.id', 't.display_name as displayName', 't.is_host_team as isHostTeam'])
        .select(eb => eb.or([eb('t.pin_hash', 'is not', null), eb('t.pin_ciphertext', 'is not', null)]).as('hasPin'))
        .orderBy('t.display_name').orderBy('t.id')).as('invited'),
      jsonObjectFrom(eb.selectFrom('game_challenges as c').whereRef('c.game_id', '=', 'g.id')
        .select(eb => [
          eb.fn.countAll().as('selected'),
          eb.fn.countAll().filterWhere('c.is_required', '=', true).as('required'),
        ])).$notNull().as('pool'),
      eb.exists(eb.selectFrom('boards as b').innerJoin('teams as t', 't.id', 'b.team_id')
        .whereRef('t.game_id', '=', 'g.id').select('b.id')).as('hasBoards'),
    ]).executeTakeFirstOrThrow()
  const teams = game.invited.map(team => ({...team, competes: !team.isHostTeam || game.hostTeamCompetes}))
  const competitorCount = teams.filter(team => team.competes).length
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  const challengeCount = Number(game.pool.selected)
  const requiredCount = Number(game.pool.required)
  const blockers: string[] = []
  if (phase === 'before_start') {
    if (!competitorCount) blockers.push('no_competitors')
    if (teams.some(team => !team.isHostTeam && !team.hasPin)) blockers.push('missing_pin')
    // A confirmed pool may need Free spaces after guest-dependent challenges are removed.
    if (!challengeCount) blockers.push('empty_pool')
    if (requiredCount > boardPositions.length) blockers.push('too_many_required')
    if (game.hasBoards) blockers.push('existing_boards')
  }
  return {
    phase, hostTeamCompetes: game.hostTeamCompetes, teams, competitorCount,
    challengeCount, requiredCount, targetSize: game.targetSize, blockers,
  }
}

export async function confirmStart(db: Kysely<DB>, host: HostSession, hostTeamCompetes: boolean) {
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').where('id', '=', host.gameId)
      .select('started_at').forUpdate().executeTakeFirstOrThrow()
    if (!await lockHostSession(tx, host)) return 'host_access_required' as const
    if (game.started_at) return {startedAt: game.started_at.toISOString()}
    const review = await readReadiness(tx, host.gameId)
    if (review.hostTeamCompetes !== hostTeamCompetes) return 'participation_changed' as const
    if (review.blockers.length) return 'not_ready' as const

    const start = await tx.updateTable('games').where('id', '=', host.gameId)
      .set({started_at: sql<Date>`clock_timestamp()`, started_by_host_session_id: host.hostSessionId})
      .returning('started_at').executeTakeFirstOrThrow()
    for (const team of review.teams) {
      if (team.competes) await drawBoard(tx, host.gameId, team.id)
    }
    await evaluateOpenings(tx, host.gameId)
    return {startedAt: start.started_at!.toISOString()}
  })
}

export async function saveParticipation(db: Kysely<DB>, host: HostSession, hostTeamCompetes: boolean) {
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').where('id', '=', host.gameId)
      .select('started_at').forUpdate().executeTakeFirstOrThrow()
    if (!await lockHostSession(tx, host)) return 'host_access_required' as const
    if (game.started_at) return 'already_started' as const
    await tx.updateTable('games').where('id', '=', host.gameId)
      .set({host_team_competes: hostTeamCompetes}).execute()
    return readReadiness(tx, host.gameId)
  })
}
