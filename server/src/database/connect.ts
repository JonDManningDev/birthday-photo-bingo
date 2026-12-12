import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import type { DB } from './types.js'

export function connectDatabase(connectionString: string) {
  const pool = new pg.Pool({connectionString})
  // A dropped COMMIT rejects the query and emits a client error. Let the service
  // reconcile the transaction instead of terminating the process on that event.
  const disconnected = () => console.warn('PostgreSQL connection lost.')
  pool.on('acquire', client => client.on('error', disconnected))
  pool.on('release', (_, client) => client.off('error', disconnected))
  pool.on('error', disconnected)
  return new Kysely<DB>({
    dialect: new PostgresDialect({pool}),
  })
}
