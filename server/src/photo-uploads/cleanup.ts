import type { Task } from 'graphile-worker'
import { sql, type Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'

const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
const staging = new RegExp(`^staging/(${uuid}(?:/${uuid})?)$`)
const gallery = new RegExp(`^gallery/(?:(${uuid}(?:/${uuid})?)/)?${uuid}[.]jpg$`)

export function cleanupPhotoUploads(db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>): Task {
  return async () => {
    try {
      const {cutoff} = await db.selectNoFrom(sql<Date>`current_timestamp - interval '24 hours'`.as('cutoff')).executeTakeFirstOrThrow()
      const inactive = sql<boolean>`coalesce(last_activity_at, created_at) <= ${cutoff}`
      const attempts = await db.selectFrom('photo_upload_attempts').select('staging_object_key')
        .where('status', '=', 'pending').where(inactive).execute()
      for (const attempt of attempts) {
        const modified = await storage.objectLastModified(attempt.staging_object_key)
        if (modified && modified > cutoff) continue
        // Retire the key before issuing DELETE. A concurrent renewal either prevents
        // this update or receives a fresh key even if deletion fails or is delayed.
        await db.updateTable('photo_upload_attempts')
          .set({status: 'expired', staging_object_key: sql<string>`'staging/' || id || '/' || gen_random_uuid()`})
          .where('staging_object_key', '=', attempt.staging_object_key)
          .where('status', '=', 'pending').where(inactive).execute()
      }
      for (const [prefix, pattern] of [['staging/', staging], ['gallery/', gallery]] as const) {
        for await (const page of storage.listKeys(prefix)) {
          const paths = new Map<string, string>()
          for (const key of page) {
            const match = pattern.exec(key)
            if (!match) continue
            // Earlier gallery paths had no staging identifier. Give any in-flight
            // write from that API a full day before considering it for deletion.
            if (!match[1]) {
              const modified = await storage.objectLastModified(key)
              if (!modified || modified > cutoff) continue
            }
            paths.set(key, match[1] ? 'staging/' + match[1] : '')
          }
          const keys = [...paths.keys()]
          if (!keys.length) continue
          // Check attempts first. A committing acceptance either still has an open
          // space here or already has a permanent link in the next snapshot.
          const active = await db.selectFrom('photo_upload_attempts as a')
            .innerJoin('board_spaces as s', 's.id', 'a.board_space_id')
            .where('a.staging_object_key', 'in', [...paths.values()]).where('s.current_photo_version_id', 'is', null)
            .select('staging_object_key').execute()
          const open = new Set(active.map(a => a.staging_object_key))
          const versions = await db.selectFrom('photo_versions')
            .where(eb => eb.or([eb('source_object_key', 'in', keys), eb('large_object_key', 'in', keys),
              eb('thumbnail_object_key', 'in', keys)]))
            .select(['source_object_key', 'large_object_key', 'thumbnail_object_key']).execute()
          const keep = new Set(versions.flatMap(v => [v.source_object_key, v.large_object_key, v.thumbnail_object_key]))
          for (const [key, stagingKey] of paths) {
            if (!keep.has(key) && !open.has(stagingKey)) await storage.deleteObject(key)
          }
        }
      }
    } catch {
      throw new Error('Temporary photo cleanup failed.')
    }
  }
}
