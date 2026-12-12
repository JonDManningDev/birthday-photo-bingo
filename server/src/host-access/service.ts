import {createHash, randomBytes, scrypt, timingSafeEqual} from 'node:crypto'
import {sql, type Kysely, type Transaction} from 'kysely'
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

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function signInHost(db: Kysely<DB>, gameId: string, sessionId: string, password: string) {
  const credential = await db.selectFrom('host_credentials').select('password_hash')
    .where('game_id', '=', gameId).executeTakeFirst()
  if (!credential) return null
  const [salt, encoded] = credential.password_hash.split('.')
  if (!timingSafeEqual(await deriveKey(password, salt!), Buffer.from(encoded!, 'hex'))) return null

  return db.transaction().execute(async trx => {
    // Coordinate with credential changes without holding locks during password verification.
    const current = await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId)
      .where('password_hash', '=', credential.password_hash).forUpdate().executeTakeFirst()
    if (!current) return null
    const parent = await trx.selectFrom('team_sessions as s').innerJoin('teams as t', 't.id', 's.team_id')
      .select('s.id').where('s.id', '=', sessionId).where('t.game_id', '=', gameId).where('t.is_host_team', '=', true)
      .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`clock_timestamp()`)
      .forShare().executeTakeFirst()
    if (!parent) return 'session_expired' as const
    await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
      .where('team_session_id', '=', sessionId).where('revoked_at', 'is', null).execute()
    const token = randomBytes(32).toString('base64url')
    const row = await trx.insertInto('host_sessions').values({
      team_session_id: sessionId, token_hash: tokenHash(token),
      expires_at: sql<Date>`least(current_timestamp + interval '8 hours',
        (select expires_at from team_sessions where id = ${sessionId}))`,
    }).returning(['expires_at', sql<number>`ceil(extract(epoch from expires_at - created_at))::int`.as('maxAge')])
      .executeTakeFirstOrThrow()
    return {token, maxAge: row.maxAge, hostAccess: {expiresAt: row.expires_at.toISOString()}}
  })
}

function activeHostSessions(db: Kysely<DB>, gameId: string, sessionId: string) {
  return db.selectFrom('host_sessions as h').innerJoin('team_sessions as s', 's.id', 'h.team_session_id')
    .innerJoin('teams as t', 't.id', 's.team_id')
    .select(['h.id as hostSessionId', 'h.expires_at as expiresAt', 's.id as sessionId', 't.id as teamId', 't.game_id as gameId'])
    .where('s.id', '=', sessionId)
    .where('t.game_id', '=', gameId).where('t.is_host_team', '=', true)
    .where('s.revoked_at', 'is', null).where('s.expires_at', '>', sql<Date>`clock_timestamp()`)
    .where('h.revoked_at', 'is', null).where('h.expires_at', '>', sql<Date>`clock_timestamp()`)
}

export async function readHostSession(db: Kysely<DB>, gameId: string, sessionId: string, token?: string) {
  if (!token) return
  return activeHostSessions(db, gameId, sessionId).where('h.token_hash', '=', tokenHash(token)).executeTakeFirst()
}

export type HostSession = NonNullable<Awaited<ReturnType<typeof readHostSession>>>

export async function lockHostSession(trx: Transaction<DB>, host: HostSession) {
  return activeHostSessions(trx, host.gameId, host.sessionId)
    .where('t.id', '=', host.teamId).where('h.id', '=', host.hostSessionId)
    .forUpdate('h').forShare(['s', 't']).executeTakeFirst()
}

export async function signOutHost(db: Kysely<DB>, host: HostSession) {
  return db.transaction().execute(async trx => {
    if (!await lockHostSession(trx, host)) return false
    await trx.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
      .where('id', '=', host.hostSessionId).execute()
    return true
  })
}
