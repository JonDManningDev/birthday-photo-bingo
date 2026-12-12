import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const deriveKey = promisify(scrypt)

export async function hashPin(pin: string) {
  if (!/^[0-9]{4}$/.test(pin)) throw new Error('A team PIN must have four digits.')
  const salt = randomBytes(16).toString('hex')
  const key = await deriveKey(pin, salt, 32) as Buffer
  return salt + '.' + key.toString('hex')
}

export async function verifyPin(pin: string, hash: string) {
  const [salt, encoded] = hash.split('.')
  const actual = await deriveKey(pin, salt!, 32) as Buffer
  const expected = Buffer.from(encoded ?? '', 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function guestPinKey(env: NodeJS.ProcessEnv) {
  const value = env.GUEST_PIN_KEY
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value) || Buffer.from(value, 'base64').toString('base64') !== value) {
    throw new Error('GUEST_PIN_KEY must be the original 32-byte server key encoded as base64.')
  }
  return Buffer.from(value, 'base64')
}

export function encryptPin(pin: string, key: Buffer, gameId: string, teamId: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(`guest-pin:v1:${gameId}:${teamId}`))
  const body = Buffer.concat([nonce, cipher.update(pin, 'ascii'), cipher.final(), cipher.getAuthTag()])
  return 'v1.' + body.toString('base64url')
}

export function decryptPin(ciphertext: string, key: Buffer, gameId: string, teamId: string) {
  try {
    const body = Buffer.from(ciphertext.slice(3), 'base64url')
    if (body.length !== 32 || ciphertext !== 'v1.' + body.toString('base64url')) throw new Error()
    const cipher = createDecipheriv('aes-256-gcm', key, body.subarray(0, 12))
    cipher.setAAD(Buffer.from(`guest-pin:v1:${gameId}:${teamId}`))
    cipher.setAuthTag(body.subarray(-16))
    return Buffer.concat([cipher.update(body.subarray(12, -16)), cipher.final()]).toString('ascii')
  } catch {
    throw new Error('Cannot decrypt guest PIN. Check GUEST_PIN_KEY and restore the original key.')
  }
}

export async function verifyGuestPinKey(db: Kysely<DB>, key: Buffer) {
  const team = await db.selectFrom('teams').select(['game_id', 'id', 'pin_ciphertext'])
    .where('pin_ciphertext', 'is not', null).executeTakeFirst()
  if (team?.pin_ciphertext != null) decryptPin(team.pin_ciphertext, key, team.game_id, team.id)
}
