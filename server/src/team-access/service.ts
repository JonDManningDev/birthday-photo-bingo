import { createHash, randomBytes } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { verifyPin } from './pin.js'

export const sessionSeconds = 30 * 24 * 60 * 60
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function listTeams(db: Kysely<DB>, gameId: string) {
  return db.selectFrom('teams').select(['id', 'display_name as displayName'])
    .select(eb => eb.exists(eb.selectFrom('team_sessions').select('id')
      .whereRef('team_id', '=', 'teams.id').where('revoked_at', 'is', null)
      .where('expires_at', '>', sql<Date>`current_timestamp`)).as('alreadyJoined'))
    .where('game_id', '=', gameId).orderBy('display_name').execute()
}

export async function joinTeam(db: Kysely<DB>, gameId: string, teamId: string, pin: string) {
  const team = await db.selectFrom('teams').innerJoin('boards', 'boards.team_id', 'teams.id')
    .select(['teams.id', 'teams.pin_hash', 'teams.display_name', 'boards.id as boardId'])
    .where('teams.game_id', '=', gameId).where('teams.id', '=', teamId).executeTakeFirst()
  if (!team?.pin_hash || !await verifyPin(pin, team.pin_hash)) return null

  const token = randomBytes(32).toString('base64url')
  const session = await db.insertInto('team_sessions').values({
    team_id: team.id, token_hash: tokenHash(token),
    expires_at: sql<Date>`current_timestamp + ${sessionSeconds} * interval '1 second'`,
  }).returning('id').executeTakeFirstOrThrow()
  return { token, context: { sessionId: session.id, team: { id: team.id, displayName: team.display_name }, boardId: team.boardId } }
}

export async function readTeamSession(db: Kysely<DB>, gameId: string, token?: string) {
  if (!token) return null
  const row = await db.selectFrom('team_sessions as s')
    .innerJoin('teams as t', 't.id', 's.team_id').innerJoin('boards as b', 'b.team_id', 't.id')
    .select(['s.id as sessionId', 't.id as teamId', 't.display_name as displayName', 'b.id as boardId'])
    .where('t.game_id', '=', gameId).where('s.token_hash', '=', tokenHash(token))
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`current_timestamp`).executeTakeFirst()
  return row ? { sessionId: row.sessionId, boardId: row.boardId, team: { id: row.teamId, displayName: row.displayName } } : null
}
