import { createHash, randomBytes } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { verifyPin } from './pin.js'

export const sessionSeconds = 30 * 24 * 60 * 60
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function readCurrentGame(db: Kysely<DB>) {
  return db.selectFrom('games').where('is_current', '=', true)
    .where(eb => eb.exists(eb.selectFrom('game_challenges').whereRef('game_id', '=', 'games.id').select('id')))
    .select('games.id').executeTakeFirst()
}

export async function listTeams(db: Kysely<DB>, gameId: string) {
  return db.selectFrom('teams').select(['id', 'display_name as displayName'])
    .select(eb => eb.exists(eb.selectFrom('team_sessions').select('id')
      .whereRef('team_id', '=', 'teams.id').where('revoked_at', 'is', null)
      .where('expires_at', '>', sql<Date>`current_timestamp`)).as('alreadyJoined'))
    .where('game_id', '=', gameId).orderBy('display_name').execute()
}

export async function joinTeam(db: Kysely<DB>, gameId: string, teamId: string, pin: string) {
  const team = await db.selectFrom('teams').select(['id', 'pin_hash'])
    .where('teams.game_id', '=', gameId).where('teams.id', '=', teamId).executeTakeFirst()
  if (!team?.pin_hash || !await verifyPin(pin, team.pin_hash)) return null

  const token = randomBytes(32).toString('base64url')
  await db.insertInto('team_sessions').values({
    team_id: team.id, token_hash: tokenHash(token),
    expires_at: sql<Date>`current_timestamp + ${sessionSeconds} * interval '1 second'`,
  }).execute()
  const context = await readTeamSession(db, gameId, token)
  return context && {token, context}
}

export async function readTeamSession(db: Kysely<DB>, gameId: string, token?: string) {
  if (!token) return null
  const row = await db.selectFrom('team_sessions as s')
    .innerJoin('teams as t', 't.id', 's.team_id')
    .innerJoin('games as g', 'g.id', 't.game_id')
    .leftJoin('boards as b', 'b.team_id', 't.id')
    .select(['s.id as sessionId', 't.id as teamId', 't.display_name as displayName', 't.is_host_team',
      'g.id as gameId', 'g.started_at', 'g.ended_at', 'b.id as boardId'])
    .where('t.game_id', '=', gameId).where('s.token_hash', '=', tokenHash(token))
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`current_timestamp`).executeTakeFirst()
  if (!row) return null
  return {
    sessionId: row.sessionId, boardId: row.started_at ? row.boardId : null, hostAccess: null,
    game: {id: row.gameId, startedAt: row.started_at, endedAt: row.ended_at,
      phase: row.ended_at ? 'ended' : row.started_at ? 'playing' : 'before_start'},
    team: {id: row.teamId, displayName: row.displayName, isHostTeam: row.is_host_team},
  } as const
}
