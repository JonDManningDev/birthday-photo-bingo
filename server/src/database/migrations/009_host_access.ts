import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.createTable('host_credentials')
    .addColumn('game_id', 'uuid', c => c.primaryKey().references('games.id'))
    .addColumn('password_hash', 'text', c => c.notNull())
    .addColumn('recovery_code_hash', 'text', c => c.notNull())
    .addColumn('created_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addColumn('password_changed_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .execute()
  await db.schema.createTable('host_sessions')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('team_session_id', 'uuid', c => c.notNull().references('team_sessions.id'))
    .addColumn('token_hash', 'text', c => c.notNull().unique())
    .addColumn('created_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addColumn('expires_at', 'timestamptz', c => c.notNull())
    .addColumn('revoked_at', 'timestamptz')
    .execute()
  await db.schema.createIndex('host_sessions_active_team_session').on('host_sessions')
    .columns(['team_session_id', 'expires_at']).where(sql<boolean>`revoked_at is null`).execute()
}
