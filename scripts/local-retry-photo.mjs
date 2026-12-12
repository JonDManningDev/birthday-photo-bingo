import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { localProjectName, root } from './local-compose.mts'

const id = process.argv[2]
if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id ?? '')) {
  throw new Error('Supply the accepted photo version UUID.')
}
const project = localProjectName(process.env)
const {WORKER_DATABASE_URL} = parseEnv(readFileSync(join(root, '.local', project, 'services.env'), 'utf8'))
const client = new pg.Client({connectionString: WORKER_DATABASE_URL})
await client.connect()
try {
  await client.query('begin')
  const version = await client.query(`select processing_status from public.photo_versions
    where id = $1 and processing_status in ('failed', 'pending') for update`, [id])
  if (!version.rowCount) throw new Error('No recoverable photo version found.')
  const job = await client.query(`select id from graphile_worker.reschedule_jobs(array(
    select id from graphile_worker.jobs where key = $1 and task_identifier = 'process_photo'
    and attempts >= max_attempts and locked_by is null), run_at := now(), attempts := 0)`, ['process_photo:' + id.toLowerCase()])
  if (!job.rowCount) throw new Error('No exhausted, unlocked processing job found for this photo.')
  // A job exhausted by an interruption may still be pending, with no recorded failure to retry.
  if (version.rows[0].processing_status === 'failed') {
    await client.query("update public.photo_versions set processing_status = 'pending' where id = $1", [id])
    await client.query(`insert into public.photo_processing_events (photo_version_id, event_type)
      values ($1, 'processing_retried')`, [id])
  }
  await client.query('commit')
  console.log('Queued the original photo version for another conversion.')
} catch (error) {
  await client.query('rollback')
  throw error
} finally {
  await client.end()
}
