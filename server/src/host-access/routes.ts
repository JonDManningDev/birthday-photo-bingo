import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify'
import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import type {Access} from '../access.js'
import {errorSchema, gameParams, joinBody, joinParams, sessionContext} from '../team-access/json-schema.js'
import {requireTeamSession} from '../team-access/session.js'
import {readCurrentGame} from '../team-access/service.js'
import {teamCookie, teamSessionToken} from '../team-access/cookie.js'
import {hostSessionCookie, requireHostSession} from './session.js'
import {claimHost, resetGuestPin, signInHost, signOutHost} from './service.js'
import {claimBody, invitation, pinReset} from './json-schema.js'

type Params = {gameId: string}
const path = '/api/games/:gameId/host/'
const schema = {
  params: gameParams,
  querystring: {type: 'object', additionalProperties: false},
  response: {200: sessionContext, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema, 429: errorSchema},
}

export async function registerHostAccess(app: FastifyInstance, {db, access, appUrl}: {
  db: Kysely<DB>, access: Access, appUrl: string | undefined,
}) {
  app.get<{Params: Params}>(path + 'invitation', {
    schema: {...schema, response: {...schema.response, 200: invitation, 503: errorSchema}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, access.host.tag, request, reply)
    if (!host) return reply
    if (!appUrl || (await readCurrentGame(db))?.id !== host.gameId) {
      return reply.code(503).send({code: 'unavailable', requestId: request.id})
    }
    return {sessionId: host.sessionId, hostSessionId: host.hostSessionId, url: appUrl}
  })

  app.post<{Params: Params & {teamId: string}, Body: {pin: string}}>(path + 'teams/:teamId/reset-pin', {
    schema: {...schema, params: joinParams, body: joinBody, response: {...schema.response, 200: pinReset}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, access.host.tag, request, reply)
    if (!host) return reply
    const error = await resetGuestPin(db, host, access.guestPinKey, request.params.teamId, request.body.pin)
    if (error) return reply.code(error === 'host_access_required' ? 403 : 409).send({code: error, requestId: request.id})
    return {sessionId: host.sessionId, hostSessionId: host.hostSessionId}
  })

  function verify(request: FastifyRequest, reply: FastifyReply, pin: string) {
    const result = access.host.verify(request.ip, pin)
    if (result.status === 'too_many_guesses') {
      reply.header('Retry-After', result.retryAfter).code(429).send({code: result.status, requestId: request.id})
    } else if (result.status === 'invalid_pin') reply.code(401).send({code: result.status, requestId: request.id})
    return result.status === 'verified'
  }

  app.post<{Params: Params, Body: {displayName: string, pin: string}}>(path + 'claim', {
    schema: {...schema, body: claimBody},
  }, async (request, reply) => {
    if (!verify(request, reply, request.body.pin)) return reply
    const result = await claimHost(db, request.params.gameId, request.body.displayName, access.host.tag,
      teamSessionToken(request.headers.cookie))
    if (typeof result === 'string') {
      return reply.code(result === 'invalid_name' ? 400 : 409).send({code: result, requestId: request.id})
    }
    reply.header('Set-Cookie', [teamCookie(result.token), hostSessionCookie(result.grant.token, result.grant.maxAge)])
    return result.context
  })

  app.post<{Params: Params, Body: {pin: string}}>(path + 'session', {
    schema: {...schema, body: joinBody},
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    if (!session.team.isHostTeam) return reply.code(403).send({code: 'host_team_required', requestId: request.id})
    if (!verify(request, reply, request.body.pin)) return reply
    const result = await signInHost(db, session.game.id, session.sessionId, access.host.tag)
    if (!result) return reply.code(401).send({code: 'session_expired', requestId: request.id})
    reply.header('Set-Cookie', hostSessionCookie(result.token, result.maxAge))
    return {...session, hostAccess: result.hostAccess}
  })

  app.delete<{Params: Params}>(path + 'session', {
    schema,
  }, async (request, reply) => {
    const host = await requireHostSession(db, access.host.tag, request, reply)
    if (!host) return reply
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!await signOutHost(db, host)) return reply.code(403).send({code: 'host_access_required', requestId: request.id})
    reply.header('Set-Cookie', hostSessionCookie())
    return host.teamSession
  })
}
