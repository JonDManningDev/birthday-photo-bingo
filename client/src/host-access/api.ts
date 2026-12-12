import {readConditional, TeamAccessError, request, type SessionContext} from '../team-access/api'

export const hostPath = (gameId: string) => '/api/games/' + encodeURIComponent(gameId) + '/host/'

export interface HostScope {
  gameId: string
  sessionId: string
  hostSessionId: string
}

type HostResponse = Pick<HostScope, 'sessionId' | 'hostSessionId'>

function checkScope(scope: HostScope, response: HostResponse) {
  if (response.sessionId !== scope.sessionId) throw new TeamAccessError('session_changed')
  // Another tab can renew just the host cookie. Keep the team's board and drafts mounted.
  if (response.hostSessionId !== scope.hostSessionId) throw new TeamAccessError('host_access_required')
}

export function hostRead<T>(resource: string) {
  return async (scope: HostScope, signal: AbortSignal, etag?: string) => {
    const result = await readConditional<T & HostResponse>(hostPath(scope.gameId) + resource, scope.sessionId, signal, etag)
    if (result) checkScope(scope, result.data)
    return result
  }
}

export async function hostWrite<T = unknown>(scope: HostScope, resource: string, options: RequestInit) {
  const result = await request<T & HostResponse>(hostPath(scope.gameId) + resource, options)
  checkScope(scope, result)
  return result
}

function post(gameId: string, operation: string, body: Record<string, string>) {
  return request<SessionContext>(hostPath(gameId) + operation, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  })
}

export const signInHost = (gameId: string, password: string) => post(gameId, 'session', {password})

export const signOutHost = (gameId: string) => request<SessionContext>(hostPath(gameId) + 'session', {method: 'DELETE'})

export const changePassword = (gameId: string, currentPassword: string, newPassword: string) =>
  post(gameId, 'password', {currentPassword, newPassword})

export const recoverPassword = (gameId: string, recoveryCode: string, newPassword: string) =>
  post(gameId, 'recovery', {recoveryCode, newPassword})
