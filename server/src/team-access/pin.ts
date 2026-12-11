import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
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
