import { Migrator } from 'kysely/migration'
import type { Kysely } from 'kysely'
import * as gamePool from './migrations/001_game_pool.js'
import * as boards from './migrations/002_boards.js'
import * as sessions from './migrations/003_team_sessions.js'
import * as uploads from './migrations/004_photo_uploads.js'
import * as workerPhotoGrants from './migrations/005_worker_photo_grants.js'
import * as pendingAttempts from './migrations/006_pending_attempts.js'
import * as scoringHistory from './migrations/007_scoring_history.js'
import * as replayScores from './migrations/008_replay_scores.js'
import * as hostAccess from './migrations/009_host_access.js'
import * as hostParticipation from './migrations/010_host_participation.js'
import * as photoProcessingEvents from './migrations/011_photo_processing_events.js'
import * as startActor from './migrations/012_start_actor.js'
import * as endActor from './migrations/013_end_actor.js'
import * as currentGame from './migrations/014_current_game.js'
import * as guestPins from './migrations/015_guest_pins.js'
import * as hostPin from './migrations/016_host_pin.js'
import * as workerGalleryKey from './migrations/017_worker_gallery_key.js'
import * as uploadCleanup from './migrations/018_upload_cleanup.js'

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
      '007_scoring_history': scoringHistory,
      '008_replay_scores': replayScores,
      '009_host_access': hostAccess,
      '010_host_participation': hostParticipation,
      '011_photo_processing_events': photoProcessingEvents,
      '012_start_actor': startActor,
      '013_end_actor': endActor,
      '014_current_game': currentGame,
      '015_guest_pins': guestPins,
      '016_host_pin': hostPin,
      '017_worker_gallery_key': workerGalleryKey,
      '018_upload_cleanup': uploadCleanup,
    })},
  })
  const { results, error } = await migrator.migrateToLatest()
  if (error) throw error
  for (const result of results ?? []) console.log(`Migration ${result.migrationName}: ${result.status}`)
}
