export const signInBody = {
  type: 'object', required: ['password'], additionalProperties: false,
  properties: {password: {type: 'string', minLength: 1, maxLength: 256}},
} as const
