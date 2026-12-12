import {createHash, randomBytes} from 'node:crypto'
import {sql, type Kysely, type Transaction} from 'kysely'
import type {DB} from '../database/types.js'

export function validTeamName(displayName: string) {
  const length = [...displayName.trim()].length
  return length >= 2 && length <= 30 && !displayName.includes('\0')
}

export const sessionSeconds = 30 * 24 * 60 * 60
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

// Called with the game's roster locked. Repeating a join keeps the original expiry.
export async function createMembership(tx: Transaction<DB>, gameId: string, teamId: string, existingToken?: string) {
  const current = await readTeamSession(tx, gameId, existingToken)
  if (current) return current.team.id === teamId ? {token: null, context: current} : null

  const token = randomBytes(32).toString('base64url')
  await tx.insertInto('team_sessions').values({
    team_id: teamId, token_hash: tokenHash(token),
    expires_at: sql<Date>`current_timestamp + ${sessionSeconds} * interval '1 second'`,
  }).execute()
  const context = await readTeamSession(tx, gameId, token)
  if (!context) throw new Error('Failed to establish team membership.')
  return {token, context}
}

export function activeMembership(db: Kysely<DB>, gameId: string, token: string) {
  return db.selectFrom('team_sessions as s')
    .innerJoin('teams as t', 't.id', 's.team_id')
    .where('t.game_id', '=', gameId).where('s.token_hash', '=', tokenHash(token))
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`clock_timestamp()`)
}

export async function readTeamSession(db: Kysely<DB>, gameId: string, token?: string) {
  if (!token) return null
  const row = await activeMembership(db, gameId, token)
    .innerJoin('games as g', 'g.id', 't.game_id')
    .leftJoin('boards as b', 'b.team_id', 't.id')
    .select(['s.id as sessionId', 't.id as teamId', 't.display_name as displayName', 't.is_host_team',
      'g.id as gameId', 'g.started_at', 'g.ended_at', 'b.id as boardId'])
    .executeTakeFirst()
  if (!row) return null
  return {
    sessionId: row.sessionId, boardId: row.started_at ? row.boardId : null, hostAccess: null,
    game: {id: row.gameId, startedAt: row.started_at, endedAt: row.ended_at,
      phase: row.ended_at ? 'ended' : row.started_at ? 'playing' : 'before_start'},
    team: {id: row.teamId, displayName: row.displayName, isHostTeam: row.is_host_team},
  } as const
}
