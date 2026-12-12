import {randomBytes} from 'node:crypto'
import {sql, type Kysely, type Transaction} from 'kysely'
import {lockHostTeamMember, lockHostSession, tokenHash} from './policies.js'
import type {HostSession} from './types.js'
import type {DB} from '../database/types.js'
import {encryptPin} from '../team-access/pin.js'
import {createMembership, readTeamSession, validTeamName} from '../team-access/membership.js'

export async function claimHost(db: Kysely<DB>, gameId: string, name: string, tag: string, existingToken?: string) {
  const displayName = name.trim()
  if (!validTeamName(displayName)) return 'invalid_name'
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').select('id').where('id', '=', gameId)
      .where('is_current', '=', true).where('started_at', 'is', null).forUpdate().executeTakeFirst()
    if (!game) return 'claim_closed' as const
    const host = await tx.selectFrom('teams').select('id').where('game_id', '=', gameId)
      .where('is_host_team', '=', true).executeTakeFirst()
    if (host) return 'host_claimed' as const
    if (await readTeamSession(tx, gameId, existingToken)) return 'session_changed' as const
    const team = await tx.insertInto('teams').values({game_id: gameId, display_name: displayName, is_host_team: true})
      .onConflict(oc => oc.doNothing()).returning('id').executeTakeFirst()
    if (!team) return 'name_taken' as const
    const member = await createMembership(tx, gameId, team.id)
    if (!member?.token) throw new Error('Failed to establish membership.')
    const grant = await issueHostSession(tx, member.context.sessionId, tag)
    return {token: member.token, grant, context: {...member.context, hostAccess: grant.hostAccess}}
  })
}

export async function resetGuestPin(db: Kysely<DB>, host: HostSession, key: Buffer, teamId: string, pin: string) {
  return db.transaction().execute(async tx => {
    // Join checks the PIN under these same locks, in game then team order.
    await tx.selectFrom('games').select('id').where('id', '=', host.gameId).forUpdate().executeTakeFirstOrThrow()
    const guest = await tx.selectFrom('teams').select('id').where('game_id', '=', host.gameId)
      .where('id', '=', teamId).where('is_host_team', '=', false).forUpdate().executeTakeFirst()
    if (!guest) return 'team_unavailable' as const
    if (!await lockHostSession(tx, host)) return 'host_access_required' as const
    await tx.updateTable('teams').set({
      pin_ciphertext: encryptPin(pin, key, host.gameId, guest.id), pin_hash: null,
    }).where('id', '=', guest.id).execute()
  })
}

export async function signInHost(db: Kysely<DB>, gameId: string, sessionId: string, tag: string) {
  return db.transaction().execute(async tx => {
    if (!await lockHostTeamMember(tx, gameId, sessionId)) return null
    return issueHostSession(tx, sessionId, tag)
  })
}

export async function issueHostSession(trx: Transaction<DB>, sessionId: string, tag: string) {
  await trx.selectFrom('team_sessions').select('id').where('id', '=', sessionId).forUpdate().executeTakeFirstOrThrow()
  await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
    .where('team_session_id', '=', sessionId).where('revoked_at', 'is', null).execute()
  const token = randomBytes(32).toString('base64url')
  const row = await trx.insertInto('host_sessions').values({
    team_session_id: sessionId, credential_tag: tag, token_hash: tokenHash(token),
    expires_at: sql<Date>`least(current_timestamp + interval '8 hours',
      (select expires_at from team_sessions where id = ${sessionId}))`,
  }).returning(['id', 'expires_at', sql<number>`ceil(extract(epoch from expires_at - created_at))::int`.as('maxAge')])
    .executeTakeFirstOrThrow()
  return {token, maxAge: row.maxAge, hostAccess: {hostSessionId: row.id, expiresAt: row.expires_at.toISOString()}}
}

export async function signOutHost(db: Kysely<DB>, host: HostSession) {
  return db.transaction().execute(async trx => {
    if (!await lockHostSession(trx, host)) return false
    await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
      .where('id', '=', host.hostSessionId).execute()
    return true
  })
}
