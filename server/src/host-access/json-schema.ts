import {joinBody} from '../team-access/json-schema.js'

const uuid = {type: 'string', format: 'uuid'} as const

export const invitation = {
  type: 'object', required: ['sessionId', 'hostSessionId', 'url'], additionalProperties: false,
  properties: {
    sessionId: uuid, hostSessionId: uuid,
    url: {type: 'string'},
  },
} as const

export const pinReset = {
  type: 'object', required: ['sessionId', 'hostSessionId'], additionalProperties: false,
  properties: {sessionId: uuid, hostSessionId: uuid},
} as const

export const claimBody = {
  type: 'object', required: ['displayName', 'pin'], additionalProperties: false,
  properties: {displayName: {type: 'string'}, pin: joinBody.properties.pin},
} as const
