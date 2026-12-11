import { Migrator } from 'kysely/migration'
import type { Kysely } from 'kysely'
import * as gamePool from './migrations/001_game_pool.js'
import * as boards from './migrations/002_boards.js'
import * as sessions from './migrations/003_team_sessions.js'
import * as uploads from './migrations/004_photo_uploads.js'
import * as workerPhotoGrants from './migrations/005_worker_photo_grants.js'
import * as pendingAttempts from './migrations/006_pending_attempts.js'

export async function migrateDatabase(db: Kysely<unknown>) {
  const migrator = new Migrator({
    db,
    migrationTableSchema: 'bingo_migrations',
    provider: {getMigrations: async () => ({
      '001_game_pool': gamePool,
      '002_boards': boards,
      '003_team_sessions': sessions,
      '004_photo_uploads': uploads,
      '005_worker_photo_grants': workerPhotoGrants,
      '006_pending_attempts': pendingAttempts,
    })},
  })
  const { results, error } = await migrator.migrateToLatest()
  if (error) throw error
  for (const result of results ?? []) console.log(`Migration ${result.migrationName}: ${result.status}`)
}
