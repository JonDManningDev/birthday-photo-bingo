import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { teamSessionToken } from '../team-access/cookie.js'
import { errorSchema } from '../team-access/json-schema.js'
import { readTeamSession } from '../team-access/service.js'
import { readBoard } from './service.js'
import { boardParams, boardResponse } from './json-schema.js'

export async function registerBoards(app: FastifyInstance, { db }: { db: Kysely<DB> }) {
  app.get<{Params: {gameId: string, boardId: string}}>('/api/games/:gameId/boards/:boardId', {
    schema: {params: boardParams, response: {200: boardResponse, 401: errorSchema, 403: errorSchema, 404: errorSchema}},
  }, async (request, reply) => {
    const token = teamSessionToken(request.headers.cookie)
    const session = await readTeamSession(db, request.params.gameId, token)
    if (!session) return reply.code(401).send({code: token ? 'session_expired' : 'session_required', requestId: request.id})
    if (session.boardId !== request.params.boardId.toLowerCase()) return reply.code(403).send({code: 'board_forbidden', requestId: request.id})
    const board = await readBoard(db, session.boardId, session.sessionId)
    if (!board) return reply.code(404).send({code: 'board_unavailable', requestId: request.id})
    const result = {...board, sessionId: session.sessionId}
    const etag = '"' + createHash('sha256').update(JSON.stringify(result)).digest('base64url') + '"'
    reply.header('ETag', etag).header('Vary', 'Cookie')
    const validators = request.headers['if-none-match']?.split(',').map(value => value.trim().replace(/^W\//, ''))
    if (validators?.some(value => value === '*' || value === etag)) return reply.code(304).send()
    return result
  })
}
