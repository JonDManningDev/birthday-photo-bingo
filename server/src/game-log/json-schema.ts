import { gameParams } from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'}
const instant = {type: 'string', format: 'date-time'}
const entry = {
  type: 'object', required: ['id', 'type', 'occurredAt'], properties: {
    id: {type: 'string'}, type: {type: 'string'}, occurredAt: instant,
    hostSessionId: {...uuid, nullable: true}, teamId: uuid, team: {type: 'string'},
    challenge: {type: 'object', required: ['en', 'es'], properties: {en: {type: 'string'}, es: {type: 'string'}}},
    photoVersionId: uuid, processingStatus: {type: 'string'}, thumbnailOnly: {type: 'boolean'},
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
  type: 'object', required: ['sessionId', 'hostSessionId', 'entries'], properties: {
    sessionId: uuid, hostSessionId: uuid, entries: {type: 'array', items: entry},
  },
}

export const logPhotoParams = {
  ...gameParams, required: ['gameId', 'photoVersionId'], properties: {...gameParams.properties, photoVersionId: uuid},
}
