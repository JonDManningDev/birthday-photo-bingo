import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('teams').addColumn('pin_hash', 'text').execute()
  await db.schema.createTable('team_sessions')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('team_id', 'uuid', c => c.notNull().references('teams.id'))
    .addColumn('token_hash', 'text', c => c.notNull().unique())
    .addColumn('created_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addColumn('expires_at', 'timestamptz', c => c.notNull())
    .addColumn('revoked_at', 'timestamptz')
    .execute()
  await db.schema.createIndex('team_sessions_active_team').on('team_sessions')
    .columns(['team_id', 'expires_at']).where(sql<boolean>`revoked_at is null`).execute()
}
