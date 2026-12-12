import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'

export async function readPhotoRendition(db: Kysely<DB>, boardId: string, photoVersionId: string, rendition: 'thumbnail' | 'large') {
  const column = rendition === 'thumbnail' ? 'v.thumbnail_object_key' : 'v.large_object_key'
  const version = await db.selectFrom('photo_versions as v')
    .innerJoin('board_spaces as s', 's.current_photo_version_id', 'v.id')
    .select(eb => eb.ref(column).as('key'))
    .where('s.board_id', '=', boardId).where('v.id', '=', photoVersionId)
    .$if(rendition === 'thumbnail', query => query.where('v.processing_status', '=', 'ready'))
    .executeTakeFirst()
  return version?.key
}
