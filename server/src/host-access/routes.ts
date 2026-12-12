import type {FastifyInstance} from 'fastify'
import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import {errorSchema, gameParams, sessionContext} from '../team-access/json-schema.js'
import {requireTeamSession} from '../team-access/session.js'
import {hostCookie} from '../team-access/cookie.js'
import {requireHostSession} from './session.js'
import {signInHost, signOutHost} from './service.js'
import {signInBody} from './json-schema.js'

type Params = {gameId: string}
const path = '/api/games/:gameId/host/session'
const response = {200: sessionContext, 401: errorSchema, 403: errorSchema, 429: errorSchema}

export async function registerHostAccess(app: FastifyInstance, {db}: {db: Kysely<DB>}) {
  const attempts = new Map<string, {count: number, until: number}>()
  const sweep = setInterval(() => {
    for (const [key, window] of attempts) if (window.until <= Date.now()) attempts.delete(key)
  }, 60_000).unref()
  app.addHook('onClose', async () => { clearInterval(sweep) })

  app.post<{Params: Params, Body: {password: string}}>(path, {
    schema: {params: gameParams, body: signInBody, response},
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    if (!session.team.isHostTeam) return reply.code(403).send({code: 'host_team_required', requestId: request.id})
    const key = request.ip + '/' + session.game.id
    const now = Date.now()
    let window = attempts.get(key)
    if (!window || window.until <= now) {
      window = {count: 0, until: now + 60_000}
      attempts.set(key, window)
    }
    if (window.count >= 5) {
      reply.header('Retry-After', Math.ceil((window.until - now) / 1000))
      return reply.code(429).send({code: 'too_many_guesses', requestId: request.id})
    }
    window.count++
    const result = await signInHost(db, session.game.id, session.sessionId, request.body.password)
    if (!result) return reply.code(401).send({code: 'invalid_password', requestId: request.id})
    window.count--
    if (result === 'session_expired') return reply.code(401).send({code: result, requestId: request.id})
    reply.header('Set-Cookie', `${hostCookie}=${result.token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${result.maxAge}`)
    return {...session, hostAccess: result.hostAccess}
  })

  app.delete<{Params: Params}>(path, {
    schema: {params: gameParams, response},
  }, async (request, reply) => {
    const host = await requireHostSession(db, request, reply)
    if (!host) return reply
    if (!await signOutHost(db, host)) return reply.code(403).send({code: 'host_access_required', requestId: request.id})
    reply.header('Set-Cookie', `${hostCookie}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`)
    return host.teamSession
  })
}
