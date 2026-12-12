import {joinBody} from '../team-access/json-schema.js'

export const invitation = {
  type: 'object', required: ['sessionId', 'hostSessionId', 'url'], additionalProperties: false,
  properties: {
    sessionId: {type: 'string', format: 'uuid'},
    hostSessionId: {type: 'string', format: 'uuid'},
    url: {type: 'string'},
  },
} as const

export const claimBody = {
  type: 'object', required: ['displayName', 'pin'], additionalProperties: false,
  properties: {displayName: {type: 'string'}, pin: joinBody.properties.pin},
} as const
