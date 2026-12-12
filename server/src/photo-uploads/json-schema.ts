import { gameParams } from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'} as const
export const attemptParams = {
  ...gameParams, required: ['gameId', 'attemptId'], properties: {...gameParams.properties, attemptId: uuid},
} as const
export const beginBody = {
  type: 'object', required: ['boardSpaceId'], properties: {boardSpaceId: uuid}, additionalProperties: false,
} as const
const count = {type: 'integer'} as const
const submissionScore = {
  type: 'object', nullable: true,
  required: ['eventId', 'lineKeys', 'bingoCounts', 'milestones', 'pointsEarned', 'bingoCount', 'bonusPoints', 'totalPoints'],
  properties: {
    eventId: uuid, lineKeys: {type: 'array', items: {type: 'string'}},
    bingoCounts: {type: 'array', items: count}, milestones: {type: 'array', items: count},
    pointsEarned: count, bingoCount: count, bonusPoints: count, totalPoints: count,
  },
} as const
const accepted = {
  type: 'object', required: ['state', 'attemptId', 'boardSpaceId', 'photoVersionId', 'acceptedAt', 'isScoringEligible', 'score'],
  properties: {state: {const: 'accepted'}, attemptId: uuid, boardSpaceId: uuid, photoVersionId: uuid,
    acceptedAt: {type: 'string', format: 'date-time'}, isScoringEligible: {type: 'boolean'}, score: submissionScore},
} as const
const occupied = {type: 'object', required: ['state', 'photoVersionId'],
  properties: {state: {const: 'occupied'}, photoVersionId: uuid}} as const
export const acceptResponse = {anyOf: [accepted, occupied]} as const
export const statusResponse = {
  anyOf: [accepted, occupied, {type: 'object', required: ['state', 'attemptId'],
    properties: {state: {enum: ['upload_required', 'staged']}, attemptId: uuid}}],
} as const
export const beginResponse = {
  anyOf: [
    {type: 'object', required: ['state', 'attemptId', 'uploadUrl'],
      properties: {state: {const: 'upload_required'}, attemptId: uuid, uploadUrl: {type: 'string'}}},
    {type: 'object', required: ['state', 'attemptId'], properties: {state: {const: 'staged'}, attemptId: uuid}},
    occupied, accepted,
  ],
} as const
