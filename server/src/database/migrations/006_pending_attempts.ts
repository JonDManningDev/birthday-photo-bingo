import {sql, type Kysely} from 'kysely'

export async function up(db: Kysely<unknown>) {
  await sql`create index photo_upload_attempts_pending_space_session
    on photo_upload_attempts (board_space_id, team_session_id, created_at desc, id)
    where status = 'pending'`.execute(db)
}
