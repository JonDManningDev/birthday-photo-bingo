const uuid = { type: 'string', format: 'uuid' } as const
export const currentGame = {
  type: 'object', required: ['id'], properties: {id: uuid}, additionalProperties: false,
} as const
export const gameParams = {
  type: 'object', required: ['gameId'], properties: { gameId: uuid }, additionalProperties: false,
} as const

export const teamProperties = { id: uuid, displayName: { type: 'string' } } as const
export const joinParams = {
  type: 'object', required: ['gameId', 'teamId'], properties: { gameId: uuid, teamId: uuid }, additionalProperties: false,
} as const
export const joinBody = {
  type: 'object', required: ['pin'], properties: { pin: { type: 'string', pattern: '^[0-9]{4}$' } }, additionalProperties: false,
} as const
export const sessionBody = {
  type: 'object', required: ['sessionId'], properties: {sessionId: uuid}, additionalProperties: false,
} as const
export const leaveBody = {
  type: 'object', required: ['sessionId', 'deleteTeam'], additionalProperties: false,
  properties: {sessionId: uuid, deleteTeam: {type: 'boolean'}},
} as const
export const leavePreview = {
  type: 'object', required: ['deleteTeam'], properties: {deleteTeam: {type: 'boolean'}},
} as const
export const departure = {
  type: 'object', required: ['left'], properties: {left: {type: 'boolean'}},
} as const
export const removalBody = {
  type: 'object', required: ['hostSessionId'], additionalProperties: false, properties: {hostSessionId: uuid},
} as const
export const removalResult = {
  type: 'object', required: ['sessionId', 'hostSessionId'], properties: {sessionId: uuid, hostSessionId: uuid},
} as const
export const createBody = {
  type: 'object', required: ['displayName', 'pin', 'confirmPin'], additionalProperties: false,
  properties: {displayName: {type: 'string'}, pin: joinBody.properties.pin, confirmPin: joinBody.properties.pin},
} as const
export const errorSchema = {
  type: 'object', required: ['code', 'requestId'], properties: { code: { type: 'string' }, requestId: { type: 'string' } },
} as const
export const sessionContext = {
  type: 'object', required: ['sessionId', 'boardId', 'team', 'game', 'hostAccess'], properties: {
    sessionId: uuid, boardId: {...uuid, nullable: true}, hostAccess: {
      type: 'object', nullable: true, required: ['hostSessionId', 'expiresAt'], properties: {hostSessionId: uuid, expiresAt: {type: 'string', format: 'date-time'}},
    },
    team: {type: 'object', required: ['id', 'displayName', 'isHostTeam'],
      properties: {...teamProperties, isHostTeam: {type: 'boolean'}}},
    game: {type: 'object', required: ['id', 'phase'],
      properties: {id: uuid, phase: {type: 'string', enum: ['before_start', 'playing', 'ended']}}},
  },
} as const

export const teamList = {
  type: 'object', required: ['teams', 'phase', 'canCreateTeam', 'canClaimHost'], properties: {
    teams: {type: 'array', items: sessionContext.properties.team},
    phase: sessionContext.properties.game.properties.phase,
    canCreateTeam: {type: 'boolean'}, canClaimHost: {type: 'boolean'},
  },
} as const

const transitionTime = {type: 'string', format: 'date-time', nullable: true} as const
export const gamePhase = {
  type: 'object', required: ['phase', 'startedAt', 'endedAt'], properties: {
    phase: sessionContext.properties.game.properties.phase, startedAt: transitionTime, endedAt: transitionTime,
  },
} as const
