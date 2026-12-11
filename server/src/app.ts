import { photoLimits } from './photo-uploads/verify-photo.js'
import { registerPhotoRenditions } from './photo-renditions/routes.js'
import { registerBoards } from './boards/routes.js'
import Fastify from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from './database/types.js'
import { registerHealthRoutes } from './health/routes.js'
import { registerTeamAccess } from './team-access/routes.js'

import { registerPhotoUploads } from './photo-uploads/routes.js'
import type { createObjectStorage } from './storage/object-storage.js'

export function createApp(db?: Kysely<DB>, storage?: ReturnType<typeof createObjectStorage>, limits = photoLimits(process.env)) {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } })
  app.register(registerHealthRoutes)
  if (db) app.register(async party => {
    party.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store') })
    party.setErrorHandler((error, request, reply) => {
      if (error instanceof Error && 'validation' in error) {
        return reply.code(400).send({ code: 'invalid_request', requestId: request.id })
      }
      return reply.code(503).send({ code: 'unavailable', requestId: request.id })
    })
    party.register(registerTeamAccess, { db })
    party.register(registerBoards, { db })
    if (storage) {
      party.register(registerPhotoUploads, { db, storage, limits })
      party.register(registerPhotoRenditions, { db, storage })
    }
  })
  return app
}
