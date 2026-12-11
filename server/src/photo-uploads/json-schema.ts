import { gameParams } from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'} as const
export const attemptParams = {
  ...gameParams, required: ['gameId', 'attemptId'], properties: {...gameParams.properties, attemptId: uuid},
} as const
export const beginBody = {
  type: 'object', required: ['boardSpaceId'], properties: {boardSpaceId: uuid}, additionalProperties: false,
} as const
export const beginResponse = {
  anyOf: [
    {type: 'object', required: ['state', 'attemptId', 'uploadUrl'],
      properties: {state: {const: 'upload_required'}, attemptId: uuid, uploadUrl: {type: 'string'}}},
    {type: 'object', required: ['state', 'photoVersionId'],
      properties: {state: {const: 'occupied'}, photoVersionId: uuid}},
  ],
} as const
