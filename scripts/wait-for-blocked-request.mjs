import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {sql} from 'kysely'

export async function waitForBlockedRequest(trx) {
  let waiting = false
  for (let i = 0; i < 250 && !waiting; i++) {
    await sql`select pg_stat_clear_snapshot()`.execute(trx)
    const blocked = await sql`select exists(select from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))) as waiting`.execute(trx)
    waiting = blocked.rows[0].waiting
    if (!waiting) await delay(20)
  }
  assert.ok(waiting)
}
