import {issueWalkInBoard} from '../boards/service.js'
import {issueHostSession} from '../host-access/service.js'
import {lockHostSession} from '../host-access/policies.js'
import type {HostSession} from '../host-access/types.js'
import type {Access} from '../access.js'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import {jsonArrayFrom} from 'kysely/helpers/postgres'
import type { DB } from '../database/types.js'
import {decryptPin, encryptPin, verifyPin} from './pin.js'
import {activeMembership, createMembership, readTeamSession, validTeamName} from './membership.js'
export {readTeamSession} from './membership.js'

export async function readCurrentGame(db: Kysely<DB>) {
  return db.selectFrom('games').where('is_current', '=', true)
    .where(eb => eb.exists(eb.selectFrom('game_challenges').whereRef('game_id', '=', 'games.id').select('id')))
    .select('games.id').executeTakeFirst()
}

export async function readLobby(db: Kysely<DB>, gameId: string) {
  const game = await db.selectFrom('games').where('id', '=', gameId)
    .select(['is_current', 'started_at', 'ended_at'])
    .select(eb => jsonArrayFrom(eb.selectFrom('teams').whereRef('game_id', '=', 'games.id')
      .select(['id', 'display_name as displayName', 'is_host_team as isHostTeam'])
      .orderBy('display_name').orderBy('id')).as('teams')).executeTakeFirst()
  if (!game) return null
  const phase = game.ended_at ? 'ended' : game.started_at ? 'playing' : 'before_start'
  return {
    teams: game.teams, phase,
    canCreateTeam: game.is_current && phase !== 'ended',
    canClaimHost: game.is_current && phase === 'before_start' && !game.teams.some(team => team.isHostTeam),
  }
}

export async function revealGuestPin(db: Kysely<DB>, key: Buffer, gameId: string, teamId: string, sessionId: string, token?: string) {
  if (!token) return 'session_required'
  const member = await activeMembership(db, gameId, token)
    .select(['s.id as sessionId', 't.id', 't.game_id', 't.is_host_team', 't.pin_ciphertext'])
    .executeTakeFirst()
  if (!member) return 'session_expired'
  if (member.sessionId !== sessionId.toLowerCase()) return 'session_changed'
  if (member.is_host_team || member.id !== teamId.toLowerCase()) return 'forbidden'
  if (member.pin_ciphertext === null) return 'pin_unavailable'
  return {pin: decryptPin(member.pin_ciphertext, key, member.game_id, member.id)}
}

export async function previewDeparture(db: Kysely<DB>, gameId: string, sessionId: string, token?: string) {
  if (!token) return 'session_required'
  const member = await activeMembership(db, gameId, token)
    .innerJoin('games as g', 'g.id', 't.game_id')
    .select(['s.id', 's.team_id', 'g.started_at'])
    .select(eb => eb.exists(eb.selectFrom('team_sessions as other')
      .whereRef('other.team_id', '=', 's.team_id').whereRef('other.id', '!=', 's.id')
      .where('other.revoked_at', 'is', null).where('other.expires_at', '>', sql<Date>`clock_timestamp()`)
      .select('other.id')).as('hasOthers'))
    .executeTakeFirst()
  if (!member) return 'session_expired'
  if (member.id !== sessionId.toLowerCase()) return 'session_changed'
  return {deleteTeam: !member.started_at && !member.hasOthers, teamId: member.team_id}
}

export async function leaveTeam(db: Kysely<DB>, gameId: string, input: {sessionId: string, deleteTeam: boolean}, token?: string) {
  return db.transaction().execute(async tx => {
    // Joins, departures and Start all lock the game before reading its roster.
    await tx.selectFrom('games').select('id').where('id', '=', gameId).forUpdate().executeTakeFirst()
    const preview = await previewDeparture(tx, gameId, input.sessionId, token)
    if (typeof preview === 'string') return preview
    if (preview.deleteTeam !== input.deleteTeam) return 'confirmation_changed' as const
    if (preview.deleteTeam) {
      await deleteWaitingTeam(tx, preview.teamId)
    } else {
      await tx.updateTable('team_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
        .where('id', '=', input.sessionId).execute()
      await tx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
        .where('team_session_id', '=', input.sessionId).where('revoked_at', 'is', null).execute()
    }
    return {left: true}
  })
}

export async function removeGuestTeam(db: Kysely<DB>, host: HostSession, teamId: string) {
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').select('started_at').where('id', '=', host.gameId)
      .forUpdate().executeTakeFirstOrThrow()
    if (!await lockHostSession(tx, host)) return 'host_access_required'
    if (game.started_at) return 'already_started'
    const team = await tx.selectFrom('teams').select('is_host_team')
      .where('game_id', '=', host.gameId).where('id', '=', teamId).executeTakeFirst()
    if (!team) return 'team_unavailable'
    if (team.is_host_team) return 'forbidden'
    await deleteWaitingTeam(tx, teamId)
  })
}

async function deleteWaitingTeam(tx: Transaction<DB>, teamId: string) {
  // Lock the parent sessions before removing grants so host sign-in cannot add a new one.
  const sessions = tx.selectFrom('team_sessions').select('id').where('team_id', '=', teamId)
  await sessions.forUpdate().execute()
  await tx.deleteFrom('host_sessions').where('team_session_id', 'in', sessions).execute()
  await tx.deleteFrom('team_sessions').where('team_id', '=', teamId).execute()
  await tx.deleteFrom('teams').where('id', '=', teamId).execute()
}

export async function joinTeam(db: Kysely<DB>, access: Access, gameId: string, teamId: string,
  pin: string, ip: string, existingToken?: string,
) {
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').select('id').where('id', '=', gameId).forUpdate().executeTakeFirst()
    if (!game) return 'team_unavailable' as const
    const team = await tx.selectFrom('teams').select(['id', 'pin_hash', 'pin_ciphertext', 'is_host_team'])
      .where('game_id', '=', game.id).where('id', '=', teamId).forUpdate().executeTakeFirst()
    if (!team) return 'team_unavailable' as const

    if (team.is_host_team) {
      const verified = access.host.verify(ip, pin)
      if (verified.status === 'too_many_guesses') return verified
      if (verified.status === 'invalid_pin') return verified.status
    } else if (team.pin_ciphertext !== null) {
      const expected = decryptPin(team.pin_ciphertext, access.guestPinKey, game.id, team.id)
      if (!timingSafeEqual(Buffer.from(pin), Buffer.from(expected))) return 'invalid_pin' as const
    } else if (!team.pin_hash || !await verifyPin(pin, team.pin_hash)) {
      return 'invalid_pin' as const
    }

    // Repeating a join keeps the original expiry.
    const current = await readTeamSession(tx, game.id, existingToken)
    if (current && current.team.id !== team.id) return 'already_joined' as const
    const member = current ? {token: null, context: current} : await createMembership(tx, game.id, team.id)
    if (team.is_host_team) {
      const grant = await issueHostSession(tx, member.context.sessionId, access.host.tag)
      return {...member, grant, context: {...member.context, hostAccess: grant.hostAccess}}
    }
    if (team.pin_ciphertext === null) {
      await tx.updateTable('teams').set({
        pin_ciphertext: encryptPin(pin, access.guestPinKey, game.id, team.id), pin_hash: null,
      }).where('id', '=', team.id).execute()
    }
    return {...member, grant: null}
  })
}

export async function createTeam(db: Kysely<DB>, gameId: string, key: Buffer,
  input: {displayName: string, pin: string, confirmPin: string}, existingToken?: string,
) {
  const displayName = input.displayName.trim()
  if (!validTeamName(displayName)) return 'invalid_name' as const
  if (input.pin !== input.confirmPin) return 'pin_mismatch' as const
  return db.transaction().execute(async tx => {
    const game = await tx.selectFrom('games').select(['id', 'started_at', 'ended_at'])
      .where('id', '=', gameId).where('is_current', '=', true).forUpdate().executeTakeFirst()
    if (!game || game.ended_at) return 'creation_closed' as const
    if (await readTeamSession(tx, game.id, existingToken)) return 'already_joined' as const

    const id = randomUUID()
    const team = await tx.insertInto('teams').values({
      id, game_id: game.id, display_name: displayName, pin_ciphertext: encryptPin(input.pin, key, game.id, id),
    }).onConflict(c => c.doNothing()).returning('id').executeTakeFirst()
    if (!team) return 'name_taken' as const
    if (game.started_at) await issueWalkInBoard(tx, game.id, id)
    return createMembership(tx, game.id, id)
  })
}
