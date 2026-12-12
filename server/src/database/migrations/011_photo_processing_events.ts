import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.createTable('photo_processing_events')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('photo_version_id', 'uuid', c => c.notNull().references('photo_versions.id'))
    .addColumn('event_type', 'text', c => c.notNull())
    .addColumn('occurred_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addCheckConstraint('processing_event_type', sql`event_type in (
      'processing_failed', 'processing_retried', 'processing_completed'
    )`)
    .execute()
  await db.schema.createIndex('photo_processing_events_by_version').on('photo_processing_events')
    .columns(['photo_version_id', 'occurred_at']).execute()

  await sql`revoke insert, update, delete on public.photo_processing_events from bingo_app`.execute(db)
  await sql`grant insert (photo_version_id, event_type) on public.photo_processing_events to bingo_worker`.execute(db)
}
