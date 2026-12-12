import type {FastifyInstance} from 'fastify'
import type {Kysely} from 'kysely'
import {conditionalResponse} from '../conditional-response.js'
import type {DB} from '../database/types.js'
import {requireHostSession} from '../host-access/session.js'
import {errorSchema, gameParams} from '../team-access/json-schema.js'
import {participationBody, readinessResponse, startResponse} from './json-schema.js'
import {confirmStart, readReadiness, saveParticipation} from './service.js'

type Params = {gameId: string}
const querystring = {type: 'object', additionalProperties: false}
const response = {200: readinessResponse, 401: errorSchema, 403: errorSchema}

export async function registerGameReadiness(app: FastifyInstance, {db, hostCredentialTag}: {db: Kysely<DB>, hostCredentialTag: string}) {
  app.get<{Params: Params}>('/api/games/:gameId/host/readiness', {
    schema: {params: gameParams, querystring, response},
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const readiness = await readReadiness(db, host.gameId)
    const result = {...readiness, sessionId: host.sessionId, hostSessionId: host.hostSessionId}
    return conditionalResponse(reply, result)
  })

  app.post<{Params: Params, Body: {hostTeamCompetes: boolean}}>('/api/games/:gameId/host/start', {
    schema: {params: gameParams, querystring, body: participationBody, response: {...response, 200: startResponse, 409: errorSchema}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const result = await confirmStart(db, host, request.body.hostTeamCompetes)
    if (typeof result === 'string') {
      return reply.code(result === 'host_access_required' ? 403 : 409).send({code: result, requestId: request.id})
    }
    return {...result, sessionId: host.sessionId, hostSessionId: host.hostSessionId}
  })

  app.put<{Params: Params, Body: {hostTeamCompetes: boolean}}>('/api/games/:gameId/host/participation', {
    schema: {params: gameParams, querystring, body: participationBody, response: {...response, 409: errorSchema}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, hostCredentialTag, request, reply)
    if (!host) return reply
    const result = await saveParticipation(db, host, request.body.hostTeamCompetes)
    if (typeof result === 'string') {
      return reply.code(result === 'already_started' ? 409 : 403).send({code: result, requestId: request.id})
    }
    return {...result, sessionId: host.sessionId, hostSessionId: host.hostSessionId}
  })
}
