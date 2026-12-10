import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.createTable('boards')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('team_id', 'uuid', c => c.notNull().unique().references('teams.id'))
    .addColumn('generated_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .execute()
  await db.schema.createTable('board_spaces')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('board_id', 'uuid', c => c.notNull().references('boards.id'))
    .addColumn('position', 'integer', c => c.notNull())
    .addColumn('game_challenge_id', 'uuid', c => c.references('game_challenges.id'))
    .addCheckConstraint('board_spaces_position_range', sql`position between 1 and 16`)
    .addUniqueConstraint('board_spaces_board_position', ['board_id', 'position'])
    .execute()
}
