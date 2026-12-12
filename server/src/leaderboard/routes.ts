import type { FastifyInstance } from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { conditionalResponse } from '../conditional-response.js'
import { errorSchema, gameParams } from '../team-access/json-schema.js'
import { requireTeamSession } from '../team-access/session.js'
import { leaderboardResponse } from './json-schema.js'
import { readLeaderboard } from './service.js'

export async function registerLeaderboard(app: FastifyInstance, { db }: { db: Kysely<DB> }) {
  app.get<{Params: {gameId: string}}>('/api/games/:gameId/leaderboard', {
    schema: {
      params: gameParams, querystring: {type: 'object', additionalProperties: false},
      response: {200: leaderboardResponse, 401: errorSchema},
    },
  }, async (request, reply) => {
    const session = await requireTeamSession(db, request, reply)
    if (!session) return reply
    const leaderboard = await readLeaderboard(db, request.params.gameId)
    return conditionalResponse(reply, {...leaderboard, sessionId: session.sessionId})
  })
}
