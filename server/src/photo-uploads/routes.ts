import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'
import { teamSessionToken } from '../team-access/cookie.js'
import { errorSchema } from '../team-access/json-schema.js'
import { readTeamSession } from '../team-access/service.js'
import { attemptParams, beginBody, beginResponse } from './json-schema.js'
import { beginPhotoUpload } from './service.js'

export async function registerPhotoUploads(app: FastifyInstance, { db, storage }: {
  db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
}) {
  app.put<{Params: {gameId: string, attemptId: string}, Body: {boardSpaceId: string}}>(
    '/api/games/:gameId/photo-upload-attempts/:attemptId', {
      schema: {params: attemptParams, body: beginBody, response: {
        200: beginResponse, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema,
      }},
    }, async (request, reply) => {
      const token = teamSessionToken(request.headers.cookie)
      const session = await readTeamSession(db, request.params.gameId, token)
      if (!session) return reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
      const attempt = await beginPhotoUpload(db, session, request.body.boardSpaceId, request.params.attemptId.toLowerCase())
      if (attempt.error) return reply.code(attempt.error === 'space_forbidden' ? 403 : 409)
        .send({code: attempt.error, requestId: request.id})
      if (attempt.state === 'occupied') return attempt
      return {state: attempt.state, attemptId: attempt.attemptId, uploadUrl: await storage.signUpload(attempt.key)}
    })
}
