import {leaderboardResponse} from '../leaderboard/json-schema.js'
import {teamProperties} from '../team-access/json-schema.js'

const count = {type: 'integer', minimum: 0}
export const endResponse = {
  type: 'object', required: ['sessionId', 'hostSessionId', 'endedAt'],
  properties: {sessionId: leaderboardResponse.properties.sessionId, hostSessionId: leaderboardResponse.properties.sessionId, endedAt: {type: 'string', format: 'date-time'}},
} as const

const counts = {
  type: 'object', required: ['accepted', 'outstanding', 'processing', 'failed', 'late'],
  properties: {accepted: count, outstanding: count, processing: count, failed: count, late: count},
}

const attention = {
  type: 'array', items: {
    type: 'object', required: ['challenge', 'status'], properties: {
      status: {type: 'string', enum: ['outstanding', 'processing', 'failed', 'thumbnail_failed']},
      challenge: {type: 'object', required: ['en', 'es'], properties: {en: {type: 'string'}, es: {type: 'string'}}},
    },
  },
}

export const dashboardResponse = {
  type: 'object',
  required: [...leaderboardResponse.required, 'hostSessionId', 'counts', 'teams'],
  properties: {
    ...leaderboardResponse.properties,
    hostSessionId: leaderboardResponse.properties.sessionId,
    counts,
    teams: {type: 'array', items: {
      type: 'object', required: ['id', 'displayName', 'competes', 'joined', 'counts', 'attention'],
      properties: {...teamProperties, competes: {type: 'boolean'}, joined: {type: 'boolean'}, counts, attention},
    }},
  },
} as const
