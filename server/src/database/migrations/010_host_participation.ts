import type {Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('games')
    .addColumn('host_team_competes', 'boolean', c => c.notNull().defaultTo(true))
    .execute()
}
