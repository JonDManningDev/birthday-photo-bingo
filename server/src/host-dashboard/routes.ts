import type {FastifyInstance} from 'fastify'
import type {Kysely} from 'kysely'
import {conditionalResponse} from '../conditional-response.js'
import type {DB} from '../database/types.js'
import {requireHostSession} from '../host-access/session.js'
import {readDashboard} from './service.js'
import {errorSchema, gameParams} from '../team-access/json-schema.js'
import {dashboardResponse} from './json-schema.js'

export async function registerHostDashboard(app: FastifyInstance, {db}: {db: Kysely<DB>}) {
  app.get<{Params: {gameId: string}}>('/api/games/:gameId/host/dashboard', {
    schema: {
      params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: dashboardResponse, 401: errorSchema, 403: errorSchema},
    },
  }, async (request, reply) => {
    const host = await requireHostSession(db, request, reply)
    if (!host) return reply
    const dashboard = await readDashboard(db, host.gameId)
    const result = {
      ...dashboard, sessionId: host.sessionId, hostExpiresAt: host.expiresAt.toISOString(), hostSessionId: host.hostSessionId,
    }
    return conditionalResponse(reply, result)
  })
}
