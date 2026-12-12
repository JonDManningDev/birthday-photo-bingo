import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  // Start and End retain their actor links to these sessions.
  await db.schema.alterTable('host_sessions').addColumn('credential_tag', 'text').execute()
  await sql`update host_sessions set revoked_at = clock_timestamp() where revoked_at is null`.execute(db)
  await sql`update teams set pin_hash = null where is_host_team`.execute(db)
  await db.schema.alterTable('teams').addCheckConstraint('teams_host_no_pin',
    sql`not is_host_team or (pin_hash is null and pin_ciphertext is null)`).execute()
  await db.schema.dropTable('host_credentials').execute()
}
