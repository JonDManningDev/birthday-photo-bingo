import type { Task } from 'graphile-worker'
import type { Kysely } from 'kysely'
import sharp from 'sharp'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'

export function processPhoto(db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>): Task {
  return async (payload, {job}) => {
    if (!payload || typeof payload !== 'object' || !('photoVersionId' in payload) ||
      typeof payload.photoVersionId !== 'string') throw new Error('Missing photo version.')
    const id = payload.photoVersionId
    const version = await db.selectFrom('photo_versions').where('id', '=', id)
      .select(['source_object_key', 'large_object_key', 'processing_status']).executeTakeFirstOrThrow()
    if (version.processing_status === 'ready') return

    try {
      const bytes = await storage.readObject(version.source_object_key)
      // Only legacy versions need a gallery rendition made from a private original.
      const large = version.large_object_key ?? 'renditions/' + id + '/large.jpg'
      const thumbnail = 'renditions/' + id + '/thumbnail.jpg'
      async function writeJpeg(key: string, edge: number, quality: number) {
        const jpeg = await sharp(bytes, {failOn: 'warning'}).autoOrient().flatten({background: 'white'})
          .resize({width: edge, height: edge, fit: 'inside', withoutEnlargement: true}).jpeg({quality}).toBuffer()
        await storage.writeObject(key, jpeg, 'image/jpeg')
      }
      if (large !== version.source_object_key) await writeJpeg(large, 2048, 85)
      await writeJpeg(thumbnail, 320, 80)
      await db.transaction().execute(async trx => {
        const completed = await trx.updateTable('photo_versions').where('id', '=', id)
          .where('processing_status', '=', 'pending')
          .set({processing_status: 'ready', thumbnail_object_key: thumbnail, large_object_key: large}).executeTakeFirst()
        if (completed.numUpdatedRows) await trx.insertInto('photo_processing_events')
          .values({photo_version_id: id, event_type: 'processing_completed'}).execute()
      })
    } catch {
      if (job.attempts >= job.max_attempts) {
        await db.transaction().execute(async trx => {
          const failed = await trx.updateTable('photo_versions').where('id', '=', id)
            .where('processing_status', '=', 'pending').set({processing_status: 'failed'}).executeTakeFirst()
          if (failed.numUpdatedRows) await trx.insertInto('photo_processing_events')
            .values({photo_version_id: id, event_type: 'processing_failed'}).execute()
        })
      }
      throw new Error('Photo rendition generation failed.')
    }
  }
}
