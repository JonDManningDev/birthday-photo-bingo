import type { Kysely } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import type { DB } from '../database/types.js'

const teamNames = new Intl.Collator('es')

export async function readLeaderboard(db: Kysely<DB>, gameId: string) {
  // Read one snapshot. Count the two award sets separately so a multi-line play cannot multiply its bonuses.
  const teams = db.selectFrom('teams as t').innerJoin('games as g', 'g.id', 't.game_id')
    .where('t.game_id', '=', gameId)
    .where(eb => eb.or([eb('t.is_host_team', '=', false), eb('g.host_team_competes', '=', true)]))
    .select(['t.id', 't.display_name as displayName'])
    .select(eb => [
      eb.selectFrom('scoring_events as e').innerJoin('bingo_lines as l', 'l.scoring_event_id', 'e.id')
        .whereRef('e.game_id', '=', 't.game_id').whereRef('e.team_id', '=', 't.id')
        .select(eb => eb.fn.countAll().as('count')).as('bingoCount'),
      eb.selectFrom('scoring_events as e').innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id')
        .whereRef('e.game_id', '=', 't.game_id').whereRef('e.team_id', '=', 't.id')
        .select(eb => eb.fn.countAll().as('count')).as('bonusPoints'),
    ])
  const game = await db.selectFrom('games').where('id', '=', gameId)
    .select(['started_at', 'ended_at', jsonArrayFrom(teams).as('teams')]).executeTakeFirstOrThrow()
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  const totals = game.teams.map(team => {
    const bingoCount = Number(team.bingoCount)
    const bonusPoints = Number(team.bonusPoints)
    return {id: team.id, displayName: team.displayName, bingoCount, bonusPoints, totalPoints: bingoCount + bonusPoints}
  })
  totals.sort((a, b) => b.totalPoints - a.totalPoints || teamNames.compare(a.displayName, b.displayName) || a.id.localeCompare(b.id))
  let rank = 0
  const standings = totals.map((team, index) => {
    if (team.totalPoints !== totals[index - 1]?.totalPoints) rank++
    return {...team, rank}
  })
  return {phase, standings}
}
