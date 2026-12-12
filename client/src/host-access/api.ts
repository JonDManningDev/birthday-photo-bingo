import {request, type SessionContext} from '../team-access/api'

const path = (gameId: string) => '/api/games/' + encodeURIComponent(gameId) + '/host/'

function post(gameId: string, operation: string, body: Record<string, string>) {
  return request<SessionContext>(path(gameId) + operation, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  })
}

export const signInHost = (gameId: string, password: string) => post(gameId, 'session', {password})

export const signOutHost = (gameId: string) => request<SessionContext>(path(gameId) + 'session', {method: 'DELETE'})

export const changePassword = (gameId: string, currentPassword: string, newPassword: string) =>
  post(gameId, 'password', {currentPassword, newPassword})

export const recoverPassword = (gameId: string, recoveryCode: string, newPassword: string) =>
  post(gameId, 'recovery', {recoveryCode, newPassword})
