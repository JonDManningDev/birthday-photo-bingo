import {createHash} from 'node:crypto'
import {sql, type Kysely, type Transaction} from 'kysely'
import type {DB} from '../database/types.js'
import type {HostSession} from './types.js'

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

function activeHostSessions(db: Kysely<DB>, gameId: string, sessionId: string, tag: string) {
  return db.selectFrom('host_sessions as h').innerJoin('team_sessions as s', 's.id', 'h.team_session_id')
    .innerJoin('teams as t', 't.id', 's.team_id')
    .select(['h.id as hostSessionId', 'h.expires_at as expiresAt', 's.id as sessionId', 't.id as teamId', 't.game_id as gameId'])
    .where('s.id', '=', sessionId).where('h.credential_tag', '=', tag)
    .where('t.game_id', '=', gameId).where('t.is_host_team', '=', true)
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`clock_timestamp()`)
    .where('h.revoked_at', 'is', null).where('h.expires_at', '>', sql<Date>`clock_timestamp()`)
}

export async function readHostSession(db: Kysely<DB>, gameId: string, sessionId: string, token: string | undefined, tag: string) {
  if (!token) return
  return activeHostSessions(db, gameId, sessionId, tag).where('h.token_hash', '=', tokenHash(token))
    .select('h.credential_tag as credentialTag').$narrowType<{credentialTag: string}>().executeTakeFirst()
}

export async function lockHostSession(trx: Transaction<DB>, host: HostSession) {
  return activeHostSessions(trx, host.gameId, host.sessionId, host.credentialTag)
    .where('t.id', '=', host.teamId).where('h.id', '=', host.hostSessionId)
    .forUpdate('h').forShare(['s', 't']).executeTakeFirst()
}

export function lockHostTeamMember(trx: Transaction<DB>, gameId: string, sessionId: string) {
  return trx.selectFrom('team_sessions as s').innerJoin('teams as t', 't.id', 's.team_id')
    .select('s.id').where('s.id', '=', sessionId).where('t.game_id', '=', gameId).where('t.is_host_team', '=', true)
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`clock_timestamp()`)
    .forUpdate('s').forShare('t').executeTakeFirst()
}
