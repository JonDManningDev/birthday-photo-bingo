import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { sessionCookie, teamSessionToken } from './cookie.js'
import { errorSchema, gameParams, joinBody, joinParams, sessionContext, teamList } from './json-schema.js'
import { joinTeam, listTeams, readTeamSession, sessionSeconds } from './service.js'

export async function registerTeamAccess(app: FastifyInstance, { db }: { db: Kysely<DB> }) {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store') })
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof Error && 'validation' in error) {
      return reply.code(400).send({ code: 'invalid_request', requestId: request.id })
    }
    return reply.code(503).send({ code: 'unavailable', requestId: request.id })
  })
  app.get<{ Params: { gameId: string } }>('/api/games/:gameId/teams', {
    schema: { params: gameParams, response: { 200: teamList } },
  }, async request => ({ teams: await listTeams(db, request.params.gameId) }))

  // Reserve guesses before PIN verification so simultaneous requests share the same limit.
  const guesses = new Map<string, { used: number, expires: number }>()
  const sweep = setInterval(() => {
    for (const [key, window] of guesses) if (window.expires <= Date.now()) guesses.delete(key)
  }, 60_000).unref()
  app.addHook('onClose', async () => { clearInterval(sweep) })

  app.post<{ Params: { gameId: string, teamId: string }, Body: { pin: string } }>('/api/games/:gameId/teams/:teamId/join', {
    schema: { params: joinParams, body: joinBody, response: { 200: sessionContext, 401: errorSchema, 429: errorSchema } },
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
    const result = await joinTeam(db, gameId, teamId, request.body.pin)
    if (!result) return reply.code(401).send({ code: 'invalid_pin', requestId: request.id })
    window.used--
    reply.header('Set-Cookie', `${sessionCookie}=${result.token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${sessionSeconds}`)
    return result.context
  })

  app.get<{ Params: { gameId: string } }>('/api/games/:gameId/session', {
    schema: { params: gameParams, response: { 200: sessionContext, 401: errorSchema } },
  }, async (request, reply) => {
    const token = teamSessionToken(request.headers.cookie)
    const context = await readTeamSession(db, request.params.gameId, token)
    if (!context) return reply.code(401).send({ code: token ? 'session_expired' : 'session_required', requestId: request.id })
    return context
  })
}
