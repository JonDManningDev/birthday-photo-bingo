import { teamProperties } from '../team-access/json-schema.js'

const count = {type: 'integer', minimum: 0}
export const leaderboardResponse = {
  type: 'object', required: ['sessionId', 'phase', 'standings'], properties: {
    sessionId: {type: 'string', format: 'uuid'},
    phase: {type: 'string', enum: ['before_start', 'playing', 'ended']},
    standings: {type: 'array', items: {
      type: 'object', required: ['id', 'displayName', 'bingoCount', 'bonusPoints', 'totalPoints', 'rank'],
      properties: {
        ...teamProperties, bingoCount: count, bonusPoints: count, totalPoints: count,
        rank: {type: 'integer', minimum: 1},
      },
    }},
  },
} as const
