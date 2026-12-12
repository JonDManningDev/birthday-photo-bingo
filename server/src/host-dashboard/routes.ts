import type {FastifyInstance} from 'fastify'
import type {Kysely} from 'kysely'
import {conditionalResponse} from '../conditional-response.js'
import type {DB} from '../database/types.js'
import {requireHostSession} from '../host-access/session.js'
import {confirmEnd, readDashboard} from './service.js'
import {errorSchema, gameParams} from '../team-access/json-schema.js'
import {dashboardResponse, endResponse} from './json-schema.js'

export async function registerHostDashboard(app: FastifyInstance, {db, hostCredentialTag}: {db: Kysely<DB>, hostCredentialTag: string}) {
  app.get<{Params: {gameId: string}}>('/api/games/:gameId/host/dashboard', {
    schema: {
      params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: dashboardResponse, 401: errorSchema, 403: errorSchema},
    },
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const dashboard = await readDashboard(db, host.gameId)
    const result = {
      ...dashboard, sessionId: host.sessionId, hostSessionId: host.hostSessionId,
    }
    return conditionalResponse(reply, result)
  })

  app.post<{Params: {gameId: string}}>('/api/games/:gameId/host/end', {
    schema: {
      params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: endResponse, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema},
    },
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    const result = await confirmEnd(db, host)
    if (typeof result === 'string') {
      return reply.code(result === 'host_access_required' ? 403 : 409).send({code: result, requestId: request.id})
    }
    return {...result, sessionId: host.sessionId, hostSessionId: host.hostSessionId}
  })
}
