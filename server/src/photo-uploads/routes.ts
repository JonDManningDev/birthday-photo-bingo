import {requireTeamSession} from '../team-access/session.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'
import { errorSchema } from '../team-access/json-schema.js'
import { acceptResponse, attemptParams, beginBody, beginResponse, statusResponse } from './json-schema.js'
import type { PhotoLimits } from './verify-photo.js'
import { acceptPhotoUpload, beginPhotoUpload, readPhotoUpload } from './service.js'

async function requireUploadSession(db: Kysely<DB>, request: FastifyRequest<{Params: {gameId: string}}>, reply: FastifyReply) {
  const session = await requireTeamSession(db, request, reply)
  if (!session) return null
  // The session cookie can change in another tab before the first grant.
  const expected = request.headers['x-team-session']
  if (expected !== undefined && expected !== session.sessionId) {
    reply.code(409).send({code: 'session_changed', requestId: request.id})
    return null
  }
  if (!session.boardId) {
    const waiting = session.game.phase === 'before_start'
    reply.code(waiting ? 409 : 403).send({code: waiting ? 'before_start' : 'space_forbidden', requestId: request.id})
    return null
  }
  return {...session, boardId: session.boardId}
}

export async function registerPhotoUploads(app: FastifyInstance, { db, storage, limits }: {
  limits: PhotoLimits, db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
}) {
  app.get<{Params: {gameId: string, attemptId: string}}>('/api/games/:gameId/photo-upload-attempts/:attemptId', {
    schema: {params: attemptParams, response: {200: statusResponse, 401: errorSchema, 403: errorSchema, 404: errorSchema, 409: errorSchema}},
  }, async (request, reply) => {
    const session = await requireUploadSession(db, request, reply)
    if (!session) return reply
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
      const session = await requireUploadSession(db, request, reply)
      if (!session) return reply
      const attempt = await beginPhotoUpload(db, session, request.params.gameId, request.body.boardSpaceId, request.params.attemptId.toLowerCase())
      if ('error' in attempt && attempt.error) {
        const status = {session_expired: 401, space_forbidden: 403, before_start: 409, free_space: 409, attempt_conflict: 409} as const
        return reply.code(status[attempt.error]).send({code: attempt.error, requestId: request.id})
      }
      if (attempt.state !== 'upload_required') return attempt
      if (await storage.hasObject(attempt.key)) return {state: 'staged', attemptId: attempt.attemptId}
      return {state: attempt.state, attemptId: attempt.attemptId, uploadUrl: await storage.signUpload(attempt.key)}
    })

  app.post<{Params: {gameId: string, attemptId: string}}>('/api/games/:gameId/photo-upload-attempts/:attemptId/accept', {
    schema: {params: attemptParams, response: {200: acceptResponse, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 409: errorSchema, 413: errorSchema, 422: errorSchema}},
  }, async (request, reply) => {
    const session = await requireUploadSession(db, request, reply)
    if (!session) return reply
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
