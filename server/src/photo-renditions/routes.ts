import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import type { createObjectStorage } from '../storage/object-storage.js'
import { teamSessionToken } from '../team-access/cookie.js'
import { errorSchema } from '../team-access/json-schema.js'
import { readTeamSession } from '../team-access/service.js'
import { renditionGrant, renditionParams } from './json-schema.js'
import { readPhotoRendition } from './service.js'

export async function registerPhotoRenditions(app: FastifyInstance, {db, storage}: {
  db: Kysely<DB>, storage: ReturnType<typeof createObjectStorage>,
}) {
  app.get<{Params: {gameId: string, boardId: string, photoVersionId: string, rendition: 'thumbnail' | 'large'}}>(
    '/api/games/:gameId/boards/:boardId/photos/:photoVersionId/:rendition', {
      schema: {params: renditionParams, response: {200: renditionGrant, 401: errorSchema, 403: errorSchema, 404: errorSchema}},
    }, async (request, reply) => {
      const token = teamSessionToken(request.headers.cookie)
      const {gameId, boardId, photoVersionId, rendition} = request.params
      const session = await readTeamSession(db, gameId, token)
      if (!session) return reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
      if (session.boardId !== boardId.toLowerCase()) return reply.code(403).send({code: 'board_forbidden', requestId: request.id})
      const key = await readPhotoRendition(db, session.boardId, photoVersionId, rendition)
      if (!key) return reply.code(404).send({code: 'photo_unavailable', requestId: request.id})
      return {url: await storage.signRead(key)}
    })
}
