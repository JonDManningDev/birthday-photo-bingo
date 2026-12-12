import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, linkSync, unlinkSync, writeFileSync } from 'node:fs'

export function prepareSecret(destination, contents) {
  if (!existsSync(destination)) {
    const temporary = destination + '.' + randomUUID()
    writeFileSync(temporary, contents, { mode: 0o600 })
    try {
      linkSync(temporary, destination)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    } finally {
      unlinkSync(temporary)
    }
  }
}

export function prepareTeamPins(destination) {
  const pin = () => String(randomInt(10000)).padStart(4, '0')
  prepareSecret(destination, `BIRTHDAY_CREW_PIN=${pin()}\nPARTY_GUESTS_PIN=${pin()}\n`)
}
