import {joinBody} from '../team-access/json-schema.js'

export const claimBody = {
  type: 'object', required: ['displayName', 'pin'], additionalProperties: false,
  properties: {displayName: {type: 'string'}, pin: joinBody.properties.pin},
} as const
