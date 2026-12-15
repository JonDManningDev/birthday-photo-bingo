import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { configureCloudflare, removeCloudflare } from '../../server/src/network-prototype/dashboard/cloudflare.ts'
import { configuration } from '../../server/src/network-prototype/start.ts'

const directory = resolve(process.env.NETWORK_PROTOTYPE_DIR ?? '.local/network-prototype')

async function setup() {
  const config = await configuration(directory)
  if (config.settings !== 'configured') return 'Check HOSTNAME and PORT in settings.env first.'
  const hostname = new URL(config.guestUrl).hostname
  // Terminal mode uses raw input. Omitting output suppresses echo for both prompts.
  const input = createInterface({input: process.stdin, terminal: !!process.stdin.isTTY})
  input.on('SIGINT', () => input.close())
  try {
    const lines = input[Symbol.asyncIterator]()
    console.log('Check the existing DNS-only A record for ' + hostname + '. DNS will stay unchanged.')
    process.stdout.write('Trial zone ID (hidden): ')
    const zone = (await lines.next()).value?.trim()
    if (!zone) return 'No zone ID supplied.'
    process.stdout.write('\nTemporary Cloudflare user API token (hidden): ')
    const token = (await lines.next()).value?.trim()
    console.log()
    if (!token) return 'No token supplied.'
    const state = await configureCloudflare(directory, {zone, token, hostname})
    if (state !== 'readable') return {
      expired: 'Token expired. Create a temporary user token.',
      'no-expiry': 'Set a short expiry on the user token.',
      unexpected: 'Expected one matching DNS-only A record with a 60-second TTL.',
      unauthorized: 'Access denied. Check the zone ID, user token and zone permissions.',
      unreadable: 'Use Windows under the account that will run the trial.',
      unavailable: 'Check internet access, Cloudflare and Windows file permissions.',
    }[state]
  } finally {
    input.close()
  }
}

try {
  if (process.argv[2] === 'remove') {
    await removeCloudflare(directory)
    console.log('Local credential removed. Revoke the token separately at Cloudflare.')
  } else {
    const error = await setup()
    if (error) {
      console.error(error)
      process.exitCode = 1
    } else console.log('Record readable. Write permission unverified. Saved under this Windows account.')
  }
} catch {
  console.error('Operation failed. Check the trial directory and Windows account.')
  process.exitCode = 1
}
