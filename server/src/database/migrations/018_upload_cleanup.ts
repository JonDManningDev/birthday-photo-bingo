import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('photo_upload_attempts').addColumn('last_activity_at', 'timestamptz').execute()
  await sql`create index photo_upload_attempts_pending_activity
    on photo_upload_attempts (coalesce(last_activity_at, created_at))
    where status = 'pending'`.execute(db)
  await db.schema.createIndex('photo_versions_large_object_key').on('photo_versions')
    .column('large_object_key').execute()
  await db.schema.createIndex('photo_versions_thumbnail_object_key').on('photo_versions')
    .column('thumbnail_object_key').execute()
  await sql`grant select (id, board_space_id, staging_object_key, status, created_at, last_activity_at),
    update (staging_object_key, status) on public.photo_upload_attempts to bingo_worker`.execute(db)
  await sql`grant select (id, current_photo_version_id) on public.board_spaces to bingo_worker`.execute(db)
  await sql`grant select (thumbnail_object_key) on public.photo_versions to bingo_worker`.execute(db)
}
