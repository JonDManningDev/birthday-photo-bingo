import {request, type SessionContext} from '../team-access/api'

const path = (gameId: string) => '/api/games/' + encodeURIComponent(gameId) + '/host/session'

export const signInHost = (gameId: string, password: string) => request<SessionContext>(path(gameId), {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password}),
})

export const signOutHost = (gameId: string) => request<SessionContext>(path(gameId), {method: 'DELETE'})
