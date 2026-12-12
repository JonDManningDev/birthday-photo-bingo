const password = {type: 'string', minLength: 1, maxLength: 256} as const
const newPassword = {...password, pattern: '\\S'}

export const signInBody = {
  type: 'object', required: ['password'], additionalProperties: false,
  properties: {password},
} as const

export const changePasswordBody = {
  type: 'object', required: ['currentPassword', 'newPassword'], additionalProperties: false,
  properties: {currentPassword: password, newPassword},
} as const

export const recoveryBody = {
  type: 'object', required: ['recoveryCode', 'newPassword'], additionalProperties: false,
  properties: {recoveryCode: {type: 'string', minLength: 1, maxLength: 32}, newPassword},
} as const
