import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { connectDatabase } from '../server/src/database/connect.ts'
import { migrateDatabase } from '../server/src/database/migrate.ts'

import { seedLocalGame } from '../server/src/database/seed.ts'

const project = process.env.BINGO_LOCAL_PROJECT ?? 'birthday-photo-bingo'
if (project !== 'birthday-photo-bingo' && !/^birthday-photo-bingo-test-[a-z0-9][a-z0-9-]*$/.test(project)) {
  throw new Error('Expected a birthday-photo-bingo local project.')
}
const settings = parseEnv(readFileSync(join('.local', project, 'services.env'), 'utf8'))
const operation = process.argv[2]
if (operation === 'types' || operation === 'types:check') {
  const require = createRequire(new URL('../server/package.json', import.meta.url))
  const args = [require.resolve('kysely-codegen/dist/cli/bin.js'), '--dialect', 'postgres',
    '--include-pattern', 'public.*', '--out-file', 'server/src/database/types.ts',
    '--log-level', 'error']
  if (operation === 'types:check') args.push('--verify')
  execFileSync(process.execPath, args, { env: { ...process.env, DATABASE_URL: settings.DATABASE_URL }, stdio: 'inherit' })
} else if (operation === 'migrate' || operation === 'seed') {
  const db = connectDatabase(operation === 'migrate' ? settings.MIGRATION_DATABASE_URL : settings.DATABASE_URL)
  try {
    if (operation === 'migrate') await migrateDatabase(db)
    else await seedLocalGame(db)
  } finally {
    await db.destroy()
  }
} else {
  throw new Error('Unknown local database operation.')
}
