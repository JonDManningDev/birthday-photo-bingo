import type {Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.alterTable('games')
    .addColumn('is_current', 'boolean', c => c.notNull().defaultTo(false)).execute()
  await db.schema.createIndex('games_one_current').unique().on('games')
    .column('is_current').where('is_current', '=', true).execute()
}
