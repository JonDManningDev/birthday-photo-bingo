import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await sql`grant select (large_object_key) on public.photo_versions to bingo_worker`.execute(db)
}
