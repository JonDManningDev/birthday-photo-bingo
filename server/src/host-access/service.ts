import {randomBytes, scrypt, timingSafeEqual} from 'node:crypto'
import {sql, type Kysely, type Transaction} from 'kysely'
import {lockHostTeamMember, lockHostSession, tokenHash} from './policies.js'
import type {HostSession} from './types.js'
import type {DB} from '../database/types.js'

function deriveKey(secret: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(secret, salt, 32, {N: 131072, maxmem: 256 * 1024 * 1024}, (error, key) =>
      error ? reject(error) : resolve(key))
  })
}

async function hashSecret(secret: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + '.' + (await deriveKey(secret, salt)).toString('hex')
}

export async function setupHostCredentials(db: Kysely<DB>, gameId: string, password: string) {
  if (!password.trim() || password.length > 256) throw new Error('Enter a password of up to 256 characters.')
  const recoveryCode = randomBytes(24).toString('base64url')
  const saved = await db.insertInto('host_credentials').values({
    game_id: gameId, password_hash: await hashSecret(password), recovery_code_hash: await hashSecret(recoveryCode),
  }).onConflict(oc => oc.column('game_id').doNothing()).returning('game_id').executeTakeFirst()
  return saved ? recoveryCode : null
}

export async function regenerateHostCode(db: Kysely<DB>, gameId: string) {
  const recoveryCode = randomBytes(24).toString('base64url')
  const saved = await db.updateTable('host_credentials').set({recovery_code_hash: await hashSecret(recoveryCode)})
    .where('game_id', '=', gameId).returning('game_id').executeTakeFirst()
  return saved ? recoveryCode : null
}

async function matches(secret: string, hash: string) {
  const [salt, encoded] = hash.split('.')
  return timingSafeEqual(await deriveKey(secret, salt!), Buffer.from(encoded!, 'hex'))
}

export async function signInHost(db: Kysely<DB>, gameId: string, sessionId: string, password: string) {
  const credential = await db.selectFrom('host_credentials').select('password_hash')
    .where('game_id', '=', gameId).executeTakeFirst()
  if (!credential || !await matches(password, credential.password_hash)) return null

  return db.transaction().execute(async trx => {
    // Coordinate with credential changes without holding locks during password verification.
    const current = await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId)
      .where('password_hash', '=', credential.password_hash).forUpdate().executeTakeFirst()
    if (!current) return null
    const parent = await lockHostTeamMember(trx, gameId, sessionId)
    if (!parent) return 'session_expired' as const
    await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
      .where('team_session_id', '=', sessionId).where('revoked_at', 'is', null).execute()
    return issueHostSession(trx, sessionId)
  })
}

async function issueHostSession(trx: Transaction<DB>, sessionId: string) {
  const token = randomBytes(32).toString('base64url')
  const row = await trx.insertInto('host_sessions').values({
    team_session_id: sessionId, token_hash: tokenHash(token),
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

export async function changeHostPassword(db: Kysely<DB>, host: HostSession, currentPassword: string, newPassword: string) {
  const credential = await db.selectFrom('host_credentials').select('password_hash')
    .where('game_id', '=', host.gameId).executeTakeFirstOrThrow()
  if (!await matches(currentPassword, credential.password_hash)) return 'invalid_password' as const
  const passwordHash = await hashSecret(newPassword)

  return db.transaction().execute(async trx => {
    const current = await trx.selectFrom('host_credentials').select('password_hash')
      .where('game_id', '=', host.gameId).forUpdate().executeTakeFirstOrThrow()
    if (current.password_hash !== credential.password_hash || !await lockHostSession(trx, host)) {
      return 'host_access_required' as const
    }
    await replacePassword(trx, host.gameId, passwordHash)
    return issueHostSession(trx, host.sessionId)
  })
}

export async function recoverHostPassword(db: Kysely<DB>, gameId: string, sessionId: string, code: string, newPassword: string) {
  const credential = await db.selectFrom('host_credentials').select('recovery_code_hash')
    .where('game_id', '=', gameId).executeTakeFirst()
  if (!credential || !await matches(code, credential.recovery_code_hash)) return 'invalid_recovery_code' as const
  const passwordHash = await hashSecret(newPassword)

  return db.transaction().execute(async trx => {
    const current = await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId)
      .where('recovery_code_hash', '=', credential.recovery_code_hash).forUpdate().executeTakeFirst()
    if (!current) return 'invalid_recovery_code' as const
    if (!await lockHostTeamMember(trx, gameId, sessionId)) return 'session_expired' as const
    await replacePassword(trx, gameId, passwordHash)
    return 'recovered' as const
  })
}

async function replacePassword(trx: Transaction<DB>, gameId: string, passwordHash: string) {
  await trx.updateTable('host_credentials')
    .set({password_hash: passwordHash, password_changed_at: sql<Date>`clock_timestamp()`})
    .where('game_id', '=', gameId).execute()
  await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
    .where('revoked_at', 'is', null)
    .where('team_session_id', 'in', trx.selectFrom('team_sessions as s').innerJoin('teams as t', 't.id', 's.team_id')
      .select('s.id').where('t.game_id', '=', gameId)).execute()
}
