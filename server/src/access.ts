import {createHmac, timingSafeEqual} from 'node:crypto'
import {sql, type Kysely} from 'kysely'
import type {DB} from './database/types.js'
import {guestPinKey, verifyGuestPinKey} from './team-access/pin.js'

export type Access = Awaited<ReturnType<typeof configureAccess>>

export async function configureAccess(db: Kysely<DB>, env: NodeJS.ProcessEnv) {
  const pin = env.HOST_PIN
  if (typeof pin !== 'string' || !/^[0-9]{4}$/.test(pin)) throw new Error('HOST_PIN must contain four digits.')
  const expected = Buffer.from(pin)
  const key = guestPinKey(env)
  await verifyGuestPinKey(db, key)
  // Keep a database snapshot from disclosing a four-digit PIN by offline enumeration.
  const tag = createHmac('sha256', key).update('bingo/host-pin/v1\0').update(pin).digest('hex')
  await db.updateTable('host_sessions').set({revoked_at: sql<Date>`clock_timestamp()`})
    .where('revoked_at', 'is', null).where('credential_tag', 'is distinct from', tag).execute()

  // All three entry paths verify the same credential. Count failures synchronously per IP.
  const attempts = new Map<string, {count: number, until: number}>()
  function verify(ip: string, guess: string) {
    const now = Date.now()
    let window = attempts.get(ip)
    if (!window || window.until <= now) {
      window = {count: 0, until: now + 60_000}
      attempts.set(ip, window)
      setTimeout(() => {
        if (attempts.get(ip) === window) attempts.delete(ip)
      }, 60_000).unref()
    }
    if (window.count >= 5) return {status: 'too_many_guesses', retryAfter: Math.ceil((window.until - now) / 1000)} as const
    if (timingSafeEqual(Buffer.from(guess), expected)) return {status: 'verified'} as const
    window.count++
    return {status: 'invalid_pin'} as const
  }
  return {guestPinKey: key, host: {verify, tag}}
}
