import {sessionContext, teamProperties} from '../team-access/json-schema.js'

const count = {type: 'integer'} as const
const flag = {type: 'boolean'} as const
export const readinessResponse = {
  type: 'object',
  required: ['sessionId', 'hostSessionId', 'phase', 'hostTeamCompetes', 'teams', 'competitorCount', 'challengeCount', 'requiredCount', 'targetSize', 'blockers'],
  properties: {
    sessionId: sessionContext.properties.sessionId, hostSessionId: sessionContext.properties.sessionId, phase: sessionContext.properties.game.properties.phase,
    hostTeamCompetes: flag,
    teams: {type: 'array', items: {
      type: 'object', required: ['id', 'displayName', 'isHostTeam', 'competes', 'hasPin'],
      properties: {...teamProperties, isHostTeam: flag, competes: flag, hasPin: flag},
    }},
    competitorCount: count, challengeCount: count, requiredCount: count, targetSize: count,
    blockers: {type: 'array', items: {type: 'string'}},
  },
} as const

export const startResponse = {
  type: 'object', required: ['sessionId', 'hostSessionId', 'startedAt'],
  properties: {sessionId: sessionContext.properties.sessionId, hostSessionId: sessionContext.properties.sessionId, startedAt: {type: 'string', format: 'date-time'}},
} as const

export const participationBody = {
  type: 'object', required: ['hostTeamCompetes'], additionalProperties: false,
  properties: {hostTeamCompetes: flag},
} as const
