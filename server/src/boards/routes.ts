import {requireTeamSession} from '../team-access/session.js'
import { conditionalResponse } from '../conditional-response.js'
import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { errorSchema } from '../team-access/json-schema.js'
import { readBoard } from './service.js'
import { boardParams, boardResponse } from './json-schema.js'

export async function registerBoards(app: FastifyInstance, { db }: { db: Kysely<DB> }) {
  app.get<{Params: {gameId: string, boardId: string}}>('/api/games/:gameId/boards/:boardId', {
    schema: {params: boardParams, response: {200: boardResponse, 401: errorSchema, 403: errorSchema, 404: errorSchema}},
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    if (session.boardId !== request.params.boardId.toLowerCase()) return reply.code(403).send({code: 'board_forbidden', requestId: request.id})
    const board = await readBoard(db, session.boardId, session.sessionId)
    if (!board) return reply.code(404).send({code: 'board_unavailable', requestId: request.id})
    const result = {...board, sessionId: session.sessionId}
    return conditionalResponse(reply, result)
  })
}
