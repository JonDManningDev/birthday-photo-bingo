import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await sql`grant select (id, source_object_key, processing_status),
    update (processing_status, thumbnail_object_key, large_object_key)
    on public.photo_versions to bingo_worker`.execute(db)
}
