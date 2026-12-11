import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.createTable('photo_upload_attempts')
    .addColumn('id', 'uuid', c => c.primaryKey())
    .addColumn('board_space_id', 'uuid', c => c.notNull().references('board_spaces.id'))
    .addColumn('team_session_id', 'uuid', c => c.notNull().references('team_sessions.id'))
    .addColumn('staging_object_key', 'text', c => c.notNull().unique())
    .addColumn('created_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addColumn('status', 'text', c => c.notNull().defaultTo('pending'))
    .addColumn('failure_code', 'text')
    .addUniqueConstraint('attempt_space', ['id', 'board_space_id'])
    .execute()
  await db.schema.createTable('photo_versions')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('upload_attempt_id', 'uuid', c => c.notNull().unique())
    .addColumn('board_space_id', 'uuid', c => c.notNull())
    .addColumn('source_object_key', 'text', c => c.notNull().unique())
    .addColumn('source_media_type', 'text', c => c.notNull())
    .addColumn('source_size_bytes', 'integer', c => c.notNull())
    .addColumn('accepted_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addColumn('is_scoring_eligible', 'boolean', c => c.notNull())
    .addColumn('processing_status', 'text', c => c.notNull().defaultTo('pending'))
    .addColumn('large_object_key', 'text')
    .addColumn('thumbnail_object_key', 'text')
    .addForeignKeyConstraint('version_attempt_space', ['upload_attempt_id', 'board_space_id'],
      'photo_upload_attempts', ['id', 'board_space_id'])
    .addUniqueConstraint('version_space', ['id', 'board_space_id'])
    .execute()
  await db.schema.alterTable('board_spaces').addColumn('current_photo_version_id', 'uuid').execute()
  await db.schema.alterTable('board_spaces').addForeignKeyConstraint('current_version_space',
    ['current_photo_version_id', 'id'], 'photo_versions', ['id', 'board_space_id']).execute()
}
