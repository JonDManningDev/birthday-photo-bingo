import { sql, type Kysely } from 'kysely'

export async function up(db: Kysely<unknown>) {
  await db.schema.createTable('scoring_events')
    .addColumn('id', 'uuid', c => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('game_id', 'uuid', c => c.notNull().references('games.id'))
    .addColumn('team_id', 'uuid', c => c.notNull().references('teams.id'))
    .addColumn('sequence_number', 'integer', c => c.notNull())
    .addColumn('event_type', 'text', c => c.notNull())
    .addColumn('photo_version_id', 'uuid', c => c.unique().references('photo_versions.id'))
    .addColumn('occurred_at', 'timestamptz', c => c.notNull().defaultTo(sql`current_timestamp`))
    .addUniqueConstraint('game_play_order', ['game_id', 'sequence_number'])
    .addCheckConstraint('scoring_event_source', sql`
      (event_type in ('game_start', 'walk_in_start') and photo_version_id is null)
      or (event_type = 'submission' and photo_version_id is not null)`)
    .execute()
  await db.schema.createIndex('team_play_order').on('scoring_events').columns(['team_id', 'sequence_number']).execute()
  await db.schema.createIndex('team_first_evaluation').on('scoring_events').columns(['team_id'])
    .unique().where(sql<boolean>`photo_version_id is null`).execute()

  await db.schema.createTable('bingo_lines')
    .addColumn('scoring_event_id', 'uuid', c => c.notNull().references('scoring_events.id'))
    .addColumn('line_key', 'text', c => c.notNull())
    .addPrimaryKeyConstraint('bingo_lines_pkey', ['scoring_event_id', 'line_key'])
    .addCheckConstraint('board_line', sql`line_key in (
      'row_1', 'row_2', 'row_3', 'row_4', 'column_1', 'column_2', 'column_3', 'column_4',
      'diagonal_down', 'diagonal_up')`)
    .execute()
  await db.schema.createTable('milestone_bonuses')
    .addColumn('scoring_event_id', 'uuid', c => c.notNull().references('scoring_events.id'))
    .addColumn('bingo_count', 'smallint', c => c.notNull())
    .addPrimaryKeyConstraint('milestone_bonuses_pkey', ['scoring_event_id', 'bingo_count'])
    .addCheckConstraint('board_milestone', sql`bingo_count between 1 and 10`)
    .execute()
}
