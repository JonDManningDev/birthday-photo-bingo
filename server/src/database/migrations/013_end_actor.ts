import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('games')
    .addColumn('ended_by_host_session_id', 'uuid', c => c.references('host_sessions.id'))
    .execute()
  await db.schema.alterTable('games')
    .addCheckConstraint('games_end_after_start',
      sql`ended_at is null or (started_at is not null and ended_at >= started_at)`)
    .execute()
}
