import { boardParams } from '../boards/json-schema.js'

export const renditionParams = {
  type: 'object', required: [...boardParams.required, 'photoVersionId', 'rendition'],
  properties: {...boardParams.properties, photoVersionId: {type: 'string', format: 'uuid'},
    rendition: {type: 'string', enum: ['thumbnail', 'large']}},
} as const

export const renditionGrant = {type: 'object', required: ['url'], properties: {url: {type: 'string'}}} as const
