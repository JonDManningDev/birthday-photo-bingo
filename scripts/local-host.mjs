import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline/promises'
import {Writable} from 'node:stream'
import {parseEnv} from 'node:util'
import {connectDatabase} from '../server/src/database/connect.ts'
import {regenerateHostCode, setupHostCredentials} from '../server/src/host-access/service.ts'
import {localProjectName} from './local-compose.mts'

const [operation, gameId] = process.argv.slice(2)
if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(gameId) || process.argv.length !== 4) {
  throw new Error('Provide the game UUID from the party link.')
}
if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Use a private interactive terminal.')

const file = join('.local', localProjectName(process.env), 'services.env')
const db = connectDatabase(parseEnv(readFileSync(file, 'utf8')).DATABASE_URL)
try {
  const team = await db.selectFrom('teams').where('game_id', '=', gameId)
    .where('is_host_team', '=', true).select('id').executeTakeFirst()
  if (!team) throw new Error('Prepare the game and its host team first.')
  let code
  if (operation === 'regenerate') {
    code = await regenerateHostCode(db, gameId)
    if (!code) throw new Error('Set up host credentials first.')
  } else if (operation === 'setup') {
    code = await setupHostCredentials(db, gameId, await promptPassword())
  } else throw new Error('Unknown host credential command.')
  if (code) process.stdout.write('Save this reusable recovery code privately. It will only be shown once.\n' + code + '\n')
  else process.stdout.write('Host credentials already exist. Nothing changed.\n')
} finally {
  await db.destroy()
}

async function promptPassword() {
  const silent = new Writable({write(_chunk, _encoding, done) { done() }})
  const terminal = createInterface({input: process.stdin, output: silent, terminal: true, historySize: 0})
  const cancel = new AbortController()
  terminal.once('SIGINT', () => cancel.abort())
  try {
    process.stdout.write('New host password (hidden): ')
    const password = await terminal.question('', {signal: cancel.signal})
    process.stdout.write('\nRepeat password (hidden): ')
    const confirmation = await terminal.question('', {signal: cancel.signal})
    if (confirmation !== password) throw new Error('Passwords differ. Nothing changed.')
    return password
  } finally {
    terminal.close()
    process.stdout.write('\n')
  }
}
