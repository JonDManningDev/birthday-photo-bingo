import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {sql} from 'kysely'

export async function waitForBlockedRequest(trx, count = 1) {
  let waiting = false
  for (let i = 0; i < 250 && !waiting; i++) {
    await sql`select pg_stat_clear_snapshot()`.execute(trx)
    // A second waiter can be blocked by the first waiter instead of the lock holder.
    const blocked = await sql`with recursive blocked(pid) as (
      select pg_backend_pid()
      union
      select a.pid from pg_stat_activity a join blocked b on b.pid = any(pg_blocking_pids(a.pid))
    ) select count(*) > ${count} as waiting from blocked`.execute(trx)
    waiting = blocked.rows[0].waiting
    if (!waiting) await delay(20)
  }
  assert.ok(waiting)
}
