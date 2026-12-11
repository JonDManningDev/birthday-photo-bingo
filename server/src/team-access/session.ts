import type {FastifyReply, FastifyRequest} from 'fastify'
import type {Kysely} from 'kysely'
import type {DB} from '../database/types.js'
import {teamSessionToken} from './cookie.js'
import {readTeamSession} from './service.js'

export async function requireTeamSession(db: Kysely<DB>, request: FastifyRequest<{Params: {gameId: string}}>, reply: FastifyReply) {
  const token = teamSessionToken(request.headers.cookie)
  const session = await readTeamSession(db, request.params.gameId, token)
  if (!session) reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
  return session
}
