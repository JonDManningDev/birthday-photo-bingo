import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify'
import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import {errorSchema, gameParams, sessionContext} from '../team-access/json-schema.js'
import {requireTeamSession} from '../team-access/session.js'
import {hostCookie} from '../team-access/cookie.js'
import {requireHostSession} from './session.js'
import {changeHostPassword, recoverHostPassword, signInHost, signOutHost} from './service.js'
import {changePasswordBody, recoveryBody, signInBody} from './json-schema.js'

type Params = {gameId: string}
const path = '/api/games/:gameId/host/'
const schema = {
  params: gameParams,
  querystring: {type: 'object', additionalProperties: false},
  response: {200: sessionContext, 400: errorSchema, 401: errorSchema, 403: errorSchema, 429: errorSchema},
}

function sessionCookie(token = '', maxAge = 0) {
  return `${hostCookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`
}

export async function registerHostAccess(app: FastifyInstance, {db}: {db: Kysely<DB>}) {
  const attempts = new Map<string, {count: number, until: number}>()
  const sweep = setInterval(() => {
    for (const [key, window] of attempts) if (window.until <= Date.now()) attempts.delete(key)
  }, 60_000).unref()
  app.addHook('onClose', async () => { clearInterval(sweep) })

  function reserveAttempt(request: FastifyRequest, reply: FastifyReply, gameId: string, credential = 'password') {
    const key = request.ip + '/' + gameId + '/' + credential
    const now = Date.now()
    let window = attempts.get(key)
    if (!window || window.until <= now) {
      window = {count: 0, until: now + 60_000}
      attempts.set(key, window)
    }
    if (window.count >= 5) {
      reply.header('Retry-After', Math.ceil((window.until - now) / 1000))
      reply.code(429).send({code: 'too_many_guesses', requestId: request.id})
      return null
    }
    window.count++
    return window
  }

  app.post<{Params: Params, Body: {password: string}}>(path + 'session', {
    schema: {...schema, body: signInBody},
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    if (!session.team.isHostTeam) return reply.code(403).send({code: 'host_team_required', requestId: request.id})
    const window = reserveAttempt(request, reply, session.game.id)
    if (!window) return reply
    const result = await signInHost(db, session.game.id, session.sessionId, request.body.password)
    if (!result) return reply.code(401).send({code: 'invalid_password', requestId: request.id})
    window.count--
    if (result === 'session_expired') return reply.code(401).send({code: result, requestId: request.id})
    reply.header('Set-Cookie', sessionCookie(result.token, result.maxAge))
    return {...session, hostAccess: result.hostAccess}
  })

  app.post<{Params: Params, Body: {currentPassword: string, newPassword: string}}>(path + 'password', {
    schema: {...schema, body: changePasswordBody},
  }, async (request, reply) => {
    const host = await requireHostSession(db, request, reply)
    if (!host) return reply
    const window = reserveAttempt(request, reply, host.gameId)
    if (!window) return reply
    const result = await changeHostPassword(db, host, request.body.currentPassword, request.body.newPassword)
    if (result === 'invalid_password') return reply.code(401).send({code: result, requestId: request.id})
    window.count--
    if (result === 'host_access_required') return reply.code(403).send({code: result, requestId: request.id})
    reply.header('Set-Cookie', sessionCookie(result.token, result.maxAge))
    return {...host.teamSession, hostAccess: result.hostAccess}
  })

  app.post<{Params: Params, Body: {recoveryCode: string, newPassword: string}}>(path + 'recovery', {
    schema: {...schema, body: recoveryBody},
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    if (!session.team.isHostTeam) return reply.code(403).send({code: 'host_team_required', requestId: request.id})
    const window = reserveAttempt(request, reply, session.game.id, 'recovery')
    if (!window) return reply
    const {recoveryCode, newPassword} = request.body
    const result = await recoverHostPassword(db, session.game.id, session.sessionId, recoveryCode, newPassword)
    if (result === 'invalid_recovery_code') return reply.code(401).send({code: result, requestId: request.id})
    window.count--
    if (result === 'session_expired') return reply.code(401).send({code: result, requestId: request.id})
    reply.header('Set-Cookie', sessionCookie())
    return session
  })

  app.delete<{Params: Params}>(path + 'session', {
    schema,
  }, async (request, reply) => {
    const host = await requireHostSession(db, request, reply)
    if (!host) return reply
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!await signOutHost(db, host)) return reply.code(403).send({code: 'host_access_required', requestId: request.id})
    reply.header('Set-Cookie', sessionCookie())
    return host.teamSession
  })
}
