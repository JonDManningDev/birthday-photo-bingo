import { gameParams } from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'} as const
const lineKeys = {type: 'array', items: {type: 'string'}} as const
const localized = {
  type: 'object', required: ['en', 'es'], properties: {en: {type: 'string'}, es: {type: 'string'}},
} as const
export const boardParams = {
  ...gameParams, required: ['gameId', 'boardId'], properties: {...gameParams.properties, boardId: uuid},
} as const
export const boardResponse = {
  type: 'object', required: ['boardId', 'sessionId', 'phase', 'score', 'spaces'],
  properties: {
    openingScore: {
      type: 'object', required: ['bingoCount', 'bonusPoints'],
      properties: {bingoCount: {type: 'integer'}, bonusPoints: {type: 'integer'}},
    },
    score: {
      type: 'object', required: ['lineKeys', 'bingoCount', 'bonusPoints', 'totalPoints'],
      properties: {lineKeys, bingoCount: {type: 'integer'}, bonusPoints: {type: 'integer'}, totalPoints: {type: 'integer'}},
    },
    boardId: uuid, sessionId: uuid, phase: {type: 'string', enum: ['before_start', 'playing', 'ended']},
    spaces: {type: 'array', items: {
      type: 'object', required: ['id', 'position', 'challenge', 'currentPhotoVersionId', 'pendingAttemptId', 'isScoringEligible', 'processingStatus', 'galleryAvailable', 'bingoLineKeys'],
      properties: {
        galleryAvailable: {type: 'boolean'},
        bingoLineKeys: lineKeys,
        pendingAttemptId: {anyOf: [uuid, {type: 'null'}]},
        isScoringEligible: {anyOf: [{type: 'null'}, {type: 'boolean'}]},
        processingStatus: {anyOf: [{type: 'null'}, {type: 'string'}]},
        currentPhotoVersionId: {anyOf: [uuid, {type: 'null'}]}, id: uuid, position: {type: 'integer'},
        challenge: {anyOf: [{type: 'null'}, {
          type: 'object', required: ['title', 'description', 'artworkKey'],
          properties: {title: localized, description: localized, artworkKey: {type: 'string'}},
        }]},
      },
    }},
  },
} as const
