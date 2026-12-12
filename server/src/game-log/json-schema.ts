import { gameParams } from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'}
const instant = {type: 'string', format: 'date-time'}
const entry = {
  type: 'object', required: ['id', 'type', 'occurredAt'], properties: {
    id: {type: 'string'}, type: {type: 'string'}, occurredAt: instant,
    hostSessionId: {...uuid, nullable: true}, team: {type: 'string'},
    challenge: {type: 'object', required: ['en', 'es'], properties: {en: {type: 'string'}, es: {type: 'string'}}},
    photoVersionId: uuid, processingStatus: {type: 'string'},
    score: {
      type: 'object', required: ['lineKeys', 'milestones', 'pointsEarned'], properties: {
        lineKeys: {type: 'array', items: {type: 'string'}},
        milestones: {type: 'array', items: {type: 'integer'}},
        pointsEarned: {type: 'integer'},
      },
    },
  },
}

export const gameLog = {
  type: 'object', required: ['sessionId', 'hostExpiresAt', 'entries'], properties: {
    sessionId: uuid, hostExpiresAt: instant, entries: {type: 'array', items: entry},
  },
}

export const logPhotoParams = {
  ...gameParams, required: ['gameId', 'photoVersionId'], properties: {...gameParams.properties, photoVersionId: uuid},
}
