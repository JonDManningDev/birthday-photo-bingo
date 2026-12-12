import {configureAccess} from './access.js'
import {registerHostDashboard} from './host-dashboard/routes.js'
import {registerGameReadiness} from './game-readiness/routes.js'
import { registerGameLog } from './game-log/routes.js'
import {registerHostAccess} from './host-access/routes.js'
import { photoLimits } from './photo-uploads/verify-photo.js'
import { registerPhotoRenditions } from './photo-renditions/routes.js'
import { registerLeaderboard } from './leaderboard/routes.js'
import { registerBoards } from './boards/routes.js'
import Fastify from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from './database/types.js'
import { registerHealthRoutes } from './health/routes.js'
import { registerTeamAccess } from './team-access/routes.js'

import { registerPhotoUploads } from './photo-uploads/routes.js'
import type { createObjectStorage } from './storage/object-storage.js'

function invitationUrl(value: string | undefined) {
  if (value === undefined) return
  const url = URL.parse(value)
  const local = url?.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!url || (!local && url.protocol !== 'https:') || url.href !== url.origin + '/') {
    throw new Error('APP_URL must be the public HTTPS root URL.')
  }
  return url.href
}

export function createApp(db?: Kysely<DB>, storage?: ReturnType<typeof createObjectStorage>, limits = photoLimits(process.env), env = process.env) {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } })
  app.register(registerHealthRoutes)
  if (db) app.register(async party => {
    party.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store') })
    party.setErrorHandler((error, request, reply) => {
      if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
        && error.statusCode >= 400 && error.statusCode < 500) {
        const status = error.statusCode
        const code = status === 413 ? 'request_too_large' : status === 415 ? 'unsupported_media_type' : 'invalid_request'
        return reply.code(status).send({ code, requestId: request.id })
      }
      return reply.code(503).send({ code: 'unavailable', requestId: request.id })
    })
    const appUrl = invitationUrl(env.APP_URL)
    const access = await configureAccess(db, env)
    const hostCredentialTag = access.host.tag
    party.register(registerTeamAccess, {db, access})
    party.register(registerHostAccess, {db, access, appUrl})
    party.register(registerGameReadiness, { db, hostCredentialTag })
    party.register(registerHostDashboard, { db, hostCredentialTag })
    party.register(registerGameLog, { db, hostCredentialTag, storage })
    party.register(registerBoards, { db })
    party.register(registerLeaderboard, { db })
    if (storage) {
      party.register(registerPhotoUploads, { db, storage, limits })
      party.register(registerPhotoRenditions, { db, storage })
    }
  })
  return app
}
