import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'
import { teamSessionToken } from '../team-access/cookie.js'
import { errorSchema } from '../team-access/json-schema.js'
import { readTeamSession } from '../team-access/service.js'
import { acceptResponse, attemptParams, beginBody, beginResponse, statusResponse } from './json-schema.js'
import type { PhotoLimits } from './verify-photo.js'
import { acceptPhotoUpload, beginPhotoUpload, readPhotoUpload } from './service.js'

export async function registerPhotoUploads(app: FastifyInstance, { db, storage, limits }: {
  limits: PhotoLimits, db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
}) {
  app.get<{Params: {gameId: string, attemptId: string}}>('/api/games/:gameId/photo-upload-attempts/:attemptId', {
    schema: {params: attemptParams, response: {200: statusResponse, 401: errorSchema, 404: errorSchema}},
  }, async (request, reply) => {
    const token = teamSessionToken(request.headers.cookie)
    const session = await readTeamSession(db, request.params.gameId, token)
    if (!session) return reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
    const attempt = await readPhotoUpload(db, storage, session, request.params.attemptId.toLowerCase())
    if (!attempt) return reply.code(404).send({code: 'attempt_not_found', requestId: request.id})
    return attempt
  })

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
      if ('error' in attempt && attempt.error) return reply.code(attempt.error === 'space_forbidden' ? 403 : 409)
        .send({code: attempt.error, requestId: request.id})
      if (attempt.state !== 'upload_required') return attempt
      return {state: attempt.state, attemptId: attempt.attemptId, uploadUrl: await storage.signUpload(attempt.key)}
    })

  app.post<{Params: {gameId: string, attemptId: string}}>('/api/games/:gameId/photo-upload-attempts/:attemptId/accept', {
    schema: {params: attemptParams, response: {200: acceptResponse, 400: errorSchema, 401: errorSchema, 404: errorSchema, 409: errorSchema, 413: errorSchema, 422: errorSchema}},
  }, async (request, reply) => {
    const token = teamSessionToken(request.headers.cookie)
    const session = await readTeamSession(db, request.params.gameId, token)
    if (!session) return reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
    if (request.body !== undefined && request.body !== null) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    const result = await acceptPhotoUpload(db, storage, limits, session, request.params.gameId, request.params.attemptId.toLowerCase())
    if ('error' in result && result.error) {
      const status = {session_expired: 401, attempt_not_found: 404, upload_missing: 404, before_start: 409, free_space: 409,
        image_too_large: 413, invalid_image: 422} as const
      return reply.code(status[result.error]).send({code: result.error, requestId: request.id})
    }
    return result
  })
}
