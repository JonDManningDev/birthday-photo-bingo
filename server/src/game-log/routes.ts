import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { conditionalResponse } from '../conditional-response.js'
import { requireHostSession } from '../host-access/session.js'
import { errorSchema, gameParams } from '../team-access/json-schema.js'
import type { createObjectStorage } from '../storage/object-storage.js'
import { renditionGrant } from '../photo-renditions/json-schema.js'
import { gameLog, logPhotoParams } from './json-schema.js'
import { readGameLog, readLogThumbnail } from './service.js'

const path = '/api/games/:gameId/host/log'
const querystring = {type: 'object', additionalProperties: false}

export async function registerGameLog(app: FastifyInstance, {db, hostCredentialTag, storage}: {
  db: Kysely<DB>, hostCredentialTag: string, storage: ReturnType<typeof createObjectStorage> | undefined,
}) {
  app.get<{Params: {gameId: string}}>(path, {
    schema: {params: gameParams, querystring, response: {200: gameLog, 401: errorSchema, 403: errorSchema}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const entries = await readGameLog(db, host.gameId)
    const log = {sessionId: host.sessionId, hostSessionId: host.hostSessionId, entries}
    return conditionalResponse(reply, log)
  })

  if (storage) app.get<{Params: {gameId: string, photoVersionId: string}}>(path + '/photos/:photoVersionId', {
    schema: {params: logPhotoParams, querystring, response: {200: renditionGrant, 401: errorSchema, 403: errorSchema, 404: errorSchema}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const key = await readLogThumbnail(db, host.gameId, request.params.photoVersionId)
    if (!key) return reply.code(404).send({code: 'photo_unavailable', requestId: request.id})
    return {url: await storage.signRead(key)}
  })
}
