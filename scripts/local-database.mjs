import { runMigrations } from 'graphile-worker'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { connectDatabase } from '../server/src/database/connect.ts'
import { fixtureId } from '../server/src/database/fixture.ts'
import { migrateDatabase } from '../server/src/database/migrate.ts'
import { prepareCurrentGame, prepareLocalGame, seedLocalGame } from '../server/src/database/seed.ts'
import { prepareTeamPins } from './local-secrets.mjs'
import { localProjectName } from './local-compose.mts'

const project = localProjectName(process.env)
const settings = parseEnv(readFileSync(join('.local', project, 'services.env'), 'utf8'))
const operation = process.argv[2]
if (operation === 'types' || operation === 'types:check') {
  const require = createRequire(new URL('../server/package.json', import.meta.url))
  const args = [require.resolve('kysely-codegen/dist/cli/bin.js'), '--dialect', 'postgres',
    '--include-pattern', 'public.*', '--out-file', 'server/src/database/types.ts',
    '--log-level', 'error']
  if (operation === 'types:check') args.push('--verify')
  execFileSync(process.execPath, args, { env: { ...process.env, DATABASE_URL: settings.DATABASE_URL }, stdio: 'inherit' })
} else if (operation === 'migrate' || operation === 'seed' || operation === 'party' || operation === 'prepare') {
  const db = connectDatabase(operation === 'migrate' ? settings.MIGRATION_DATABASE_URL : settings.DATABASE_URL)
  try {
    if (operation === 'migrate') {
      await migrateDatabase(db)
      await runMigrations({connectionString: settings.WORKER_DATABASE_URL})
    } else if (operation === 'party') {
      await prepareCurrentGame(db)
    } else if (operation === 'prepare') {
      const gameId = process.argv[3]?.toLowerCase() ?? randomUUID()
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(gameId) || gameId === fixtureId(1) || process.argv.length > 4) {
        throw new Error('Expected a rehearsal UUID. Use local:seed for the automatically started fixture.')
      }
      const file = join('.local', project, 'team-pins-' + gameId + '.env')
      if (!existsSync(file) && await db.selectFrom('games').where('id', '=', gameId).select('id').executeTakeFirst()) {
        throw new Error('This game already exists. Restore its original team PIN file to resume setup.')
      }
      prepareTeamPins(file)
      const pins = parseEnv(readFileSync(file, 'utf8'))
      await prepareLocalGame(db, [pins.BIRTHDAY_CREW_PIN, pins.PARTY_GUESTS_PIN], gameId)
      console.log(`Party link: /?game=${gameId}\nPrivate team PIN file: ${file}`)
    } else {
      const file = join('.local', project, 'team-pins.env')
      prepareTeamPins(file)
      const pins = parseEnv(readFileSync(file, 'utf8'))
      await seedLocalGame(db, [pins.BIRTHDAY_CREW_PIN, pins.PARTY_GUESTS_PIN])
    }
  } finally {
    await db.destroy()
  }
} else {
  throw new Error('Unknown local database operation.')
}
