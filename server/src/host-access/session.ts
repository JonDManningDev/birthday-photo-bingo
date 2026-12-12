import type {FastifyReply, FastifyRequest} from 'fastify'
import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import {cookieValue, hostCookie} from '../team-access/cookie.js'
import {requireTeamSession} from '../team-access/session.js'
import {readHostSession} from './policies.js'

export async function requireHostSession(db: Kysely<DB>, request: FastifyRequest<{Params: {gameId: string}}>, reply: FastifyReply) {
  const teamSession = await requireTeamSession(db, request, reply)
  if (!teamSession) return null
  const token = cookieValue(hostCookie, request.headers.cookie)
  const host = await readHostSession(db, teamSession.game.id, teamSession.sessionId, token, request.server.hostCredentialTag)
  if (!host) {
    reply.code(403).send({code: 'host_access_required', requestId: request.id})
    return null
  }
  return {...host, teamSession}
}


declare module 'fastify' {
  interface FastifyInstance {
    hostCredentialTag: string
  }
}

export function hostSessionCookie(token = '', maxAge = 0) {
  return `${hostCookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`
}
