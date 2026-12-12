import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  const conflicts = await sql`
    select 1 from teams group by game_id, lower(btrim(display_name))
    having count(*) > 1 limit 1
  `.execute(db)
  if (conflicts.rows.length) {
    throw new Error('Resolve duplicate team names in the same game (ignoring case and surrounding spaces) before migrating.')
  }
  await db.schema.createIndex('teams_game_name_unique').unique().on('teams')
    .column('game_id').expression(sql`lower(btrim(display_name))`).execute()
  await db.schema.alterTable('teams').addColumn('pin_ciphertext', 'text').execute()
}
