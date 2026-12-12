import type {Access} from '../access.js'
import {hostSessionCookie, requireHostSession} from '../host-access/session.js'
import {readHostSession} from '../host-access/policies.js'
import { conditionalPublicResponse, conditionalResponse } from '../conditional-response.js'
import {requireTeamSession} from './session.js'
import {departure, leaveBody, leavePreview, removalBody, removalResult} from './json-schema.js'
import {leaveTeam, previewDeparture, removeGuestTeam} from './service.js'
import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { cookieValue, hostCookie, teamCookie, teamSessionToken } from './cookie.js'
import { createBody, currentGame, errorSchema, gameParams, gamePhase, joinBody, joinParams, revealBody, sessionContext, teamList } from './json-schema.js'
import { createTeam, joinTeam, readLobby, readCurrentGame, revealGuestPin } from './service.js'

export async function registerTeamAccess(app: FastifyInstance, { db, access }: { db: Kysely<DB>, access: Access }) {
  app.get('/api/games/current', {
    schema: {
      querystring: {type: 'object', additionalProperties: false},
      response: {200: currentGame, 503: errorSchema},
    },
  }, async (request, reply) => {
    const game = await readCurrentGame(db)
    if (!game) return reply.code(503).send({code: 'party_not_ready', requestId: request.id})
    return game
  })

  app.get<{ Params: { gameId: string } }>('/api/games/:gameId/teams', {
    schema: {params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: teamList, 404: errorSchema}},
  }, async (request, reply) => {
    const lobby = await readLobby(db, request.params.gameId)
    if (!lobby) return reply.code(404).send({code: 'game_unavailable', requestId: request.id})
    return conditionalPublicResponse(reply, lobby)
  })

  app.get<{Params: {gameId: string}}>('/api/games/:gameId/phase', {
    schema: {
      params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: gamePhase, 401: errorSchema},
    },
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    reply.header('X-Team-Session', session.sessionId)
    return conditionalResponse(reply, {...session.game, sessionId: session.sessionId})
  })

  app.post<{Params: {gameId: string}, Body: {displayName: string, pin: string, confirmPin: string}}>('/api/games/:gameId/teams', {
    schema: {params: gameParams, querystring: {type: 'object', additionalProperties: false}, body: createBody,
      response: {200: sessionContext, 400: errorSchema, 409: errorSchema}},
  }, async (request, reply) => {
    const result = await createTeam(db, request.params.gameId, access.guestPinKey, request.body, teamSessionToken(request.headers.cookie))
    if (typeof result === 'string') {
      return reply.code(result === 'invalid_name' || result === 'pin_mismatch' ? 400 : 409).send({code: result, requestId: request.id})
    }
    if (!result?.token) throw new Error('Unable to establish team membership.')
    reply.header('Set-Cookie', teamCookie(result.token))
    return result.context
  })

  app.post<{Params: {gameId: string, teamId: string}, Body: {sessionId: string}}>('/api/games/:gameId/teams/:teamId/reveal-pin', {
    schema: {params: joinParams, querystring: {type: 'object', additionalProperties: false}, body: revealBody,
      response: {200: joinBody, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema}},
  }, async (request, reply) => {
    const {gameId, teamId} = request.params
    const result = await revealGuestPin(db, access.guestPinKey, gameId, teamId, request.body.sessionId, teamSessionToken(request.headers.cookie))
    if (typeof result === 'string') {
      const status = result === 'forbidden' ? 403 : result === 'pin_unavailable' ? 409 : 401
      return reply.code(status).send({code: result, requestId: request.id})
    }
    return result
  })

  const leaveSchema = {params: gameParams, querystring: {type: 'object', additionalProperties: false}}
  const errors = {400: errorSchema, 401: errorSchema, 409: errorSchema}
  app.post<{Params: {gameId: string}, Body: {sessionId: string}}>('/api/games/:gameId/session/leave-preview', {
    schema: {...leaveSchema, body: revealBody, response: {200: leavePreview, ...errors}},
  }, async (request, reply) => {
    const result = await previewDeparture(db, request.params.gameId, request.body.sessionId, teamSessionToken(request.headers.cookie))
    if (typeof result === 'string') return reply.code(401).send({code: result, requestId: request.id})
    return result
  })

  app.post<{Params: {gameId: string}, Body: {sessionId: string, deleteTeam: boolean}}>('/api/games/:gameId/session/leave', {
    schema: {...leaveSchema, body: leaveBody, response: {200: departure, ...errors}},
  }, async (request, reply) => {
    const result = await leaveTeam(db, request.params.gameId, request.body, teamSessionToken(request.headers.cookie))
    if (typeof result === 'string') {
      return reply.code(result === 'confirmation_changed' ? 409 : 401).send({code: result, requestId: request.id})
    }
    reply.header('Set-Cookie', [teamCookie(), hostSessionCookie()])
    return result
  })

  app.delete<{Params: {gameId: string, teamId: string}, Body: {hostSessionId: string}}>('/api/games/:gameId/host/teams/:teamId', {
    schema: {params: joinParams, querystring: leaveSchema.querystring, body: removalBody,
      response: {200: removalResult, 403: errorSchema, ...errors}},
  }, async (request, reply) => {
    const host = await requireHostSession(db, request, reply)
    if (!host) return reply
    if (host.hostSessionId !== request.body.hostSessionId.toLowerCase()) {
      return reply.code(403).send({code: 'host_access_required', requestId: request.id})
    }
    const error = await removeGuestTeam(db, host, request.params.teamId)
    if (error) {
      return reply.code(error === 'host_access_required' || error === 'forbidden' ? 403 : 409)
        .send({code: error, requestId: request.id})
    }
    return {sessionId: host.sessionId, hostSessionId: host.hostSessionId}
  })

  // Reserve guesses before PIN verification so simultaneous requests share the same limit.
  const guesses = new Map<string, { used: number, expires: number }>()
  const sweep = setInterval(() => {
    for (const [key, window] of guesses) if (window.expires <= Date.now()) guesses.delete(key)
  }, 60_000).unref()
  app.addHook('onClose', async () => { clearInterval(sweep) })

  app.post<{ Params: { gameId: string, teamId: string }, Body: { pin: string } }>('/api/games/:gameId/teams/:teamId/join', {
    schema: { params: joinParams, querystring: {type: 'object', additionalProperties: false}, body: joinBody,
      response: {200: sessionContext, 400: errorSchema, 401: errorSchema, 409: errorSchema, 429: errorSchema} },
  }, async (request, reply) => {
    const { gameId, teamId } = request.params
    const key = request.ip + '/' + teamId.toLowerCase()
    const now = Date.now()
    let window = guesses.get(key)
    if (!window || window.expires <= now) {
      window = { used: 0, expires: now + 60_000 }
      guesses.set(key, window)
    }
    if (window.used >= 5) {
      reply.header('Retry-After', Math.ceil((window.expires - now) / 1000))
      return reply.code(429).send({ code: 'too_many_guesses', requestId: request.id })
    }
    window.used++
    const result = await joinTeam(db, access, gameId, teamId, request.body.pin, request.ip, teamSessionToken(request.headers.cookie))
    if (result !== 'invalid_pin') window.used--
    if (typeof result === 'number') {
      reply.header('Retry-After', result)
      return reply.code(429).send({code: 'too_many_guesses', requestId: request.id})
    }
    if (typeof result === 'string') {
      return reply.code(result === 'already_joined' ? 409 : 401).send({code: result, requestId: request.id})
    }
    if (result.token) reply.header('Set-Cookie', teamCookie(result.token))
    if (result.grant) reply.header('Set-Cookie', hostSessionCookie(result.grant.token, result.grant.maxAge))
    return result.context
  })

  app.get<{ Params: { gameId: string } }>('/api/games/:gameId/session', {
    schema: { params: gameParams, response: { 200: sessionContext, 401: errorSchema } },
  }, async (request, reply) => {
    const context = await requireTeamSession(db, request, reply)
    if (!context) return reply
    if (!context.team.isHostTeam) return context
    const host = await readHostSession(db, context.game.id, context.sessionId, cookieValue(hostCookie, request.headers.cookie), access.host.tag)
    return host ? {...context, hostAccess: {hostSessionId: host.hostSessionId, expiresAt: host.expiresAt.toISOString()}} : context
  })
}
