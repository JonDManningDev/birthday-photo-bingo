import Fastify from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from './database/types.js'
import { registerHealthRoutes } from './health/routes.js'
import { registerTeamAccess } from './team-access/routes.js'

export function createApp(db?: Kysely<DB>) {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } })
  app.register(registerHealthRoutes)
  if (db) app.register(registerTeamAccess, { db })
  return app
}
