import { sql, type Kysely } from 'kysely'
import type { DB } from '../types.js'
import { insertAwards, scorePlay } from '../../scoring/service.js'

export async function up(db: Kysely<DB>) {
  // The pre-scoring seed issued initial boards just after Start, without a separate walk-in phase.
  // Keep timestamps in PostgreSQL throughout to preserve microsecond precision.
  await sql`select id from games where started_at is not null order by id for update`.execute(db)
  await sql`
    with initial as (
      select g.id as game_id, t.id as team_id, b.id as board_id, g.started_at
      from games g join teams t on t.game_id = g.id join boards b on b.team_id = t.id
      where g.started_at is not null and (g.ended_at is null or b.generated_at <= g.ended_at)
    ), photos as (
      select distinct on (s.id) i.game_id, i.team_id, v.id, v.accepted_at
      from initial i join board_spaces s on s.board_id = i.board_id
      join photo_versions v on v.board_space_id = s.id
      where v.is_scoring_eligible
      order by s.id, v.accepted_at, v.id
    ), plays as (
      select game_id, team_id, 'game_start' as event_type, null::uuid as photo_version_id, started_at as occurred_at
      from initial
      union all
      select game_id, team_id, 'submission', id, accepted_at from photos
    )
    insert into scoring_events (game_id, team_id, event_type, photo_version_id, occurred_at, sequence_number)
    select game_id, team_id, event_type, photo_version_id, occurred_at,
      row_number() over (partition by game_id order by event_type, occurred_at, photo_version_id, team_id)
    from plays
  `.execute(db)

  const free = await db.selectFrom('board_spaces as s').innerJoin('boards as b', 'b.id', 's.board_id')
    .where('s.game_challenge_id', 'is', null).select(['b.team_id', 's.position']).execute()
  const events = await db.selectFrom('scoring_events as e')
    .leftJoin('photo_versions as v', 'v.id', 'e.photo_version_id')
    .leftJoin('board_spaces as s', 's.id', 'v.board_space_id')
    .select(['e.id', 'e.game_id', 'e.team_id', 's.position'])
    .orderBy('e.game_id').orderBy('e.sequence_number').execute()
  const teams = new Map<string, {completed: Set<number>, lines: Set<string>}>()
  const claimed = new Set<number>()
  let gameId: string | undefined
  for (const event of events) {
    if (gameId !== event.game_id) {
      gameId = event.game_id
      claimed.clear()
    }
    const opening = event.position === null
    if (opening) {
      const positions = free.filter(s => s.team_id === event.team_id).map(s => s.position)
      teams.set(event.team_id, {completed: new Set(positions), lines: new Set()})
    }
    const team = teams.get(event.team_id)!
    if (event.position !== null) team.completed.add(event.position)
    // Starting teams share the same instant, so only later plays compete with earlier awards.
    const awards = scorePlay(team.completed, team.lines, opening ? new Set() : claimed)
    await insertAwards(db, event.id, awards)
    for (const key of awards.lineKeys) team.lines.add(key)
    for (const count of awards.milestones) claimed.add(count)
  }
}
