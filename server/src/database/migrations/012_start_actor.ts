import type {Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('games')
    .addColumn('started_by_host_session_id', 'uuid', c => c.references('host_sessions.id'))
    .execute()
}
