export interface Team {
  id: string
  displayName: string
}

export interface SessionContext {
  team: Team
  sessionId: string
  boardId: string
}

export interface ListedTeam extends Team {
  alreadyJoined: boolean
}

export class TeamAccessError extends Error {}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new TeamAccessError(error.code ?? 'unavailable')
  }
  return response.json()
}

const base = (gameId: string) => '/api/games/' + encodeURIComponent(gameId)
export const readSession = (gameId: string, signal: AbortSignal) =>
  request<SessionContext>(base(gameId) + '/session', { signal })
export const listTeams = (gameId: string, signal: AbortSignal) =>
  request<{ teams: ListedTeam[] }>(base(gameId) + '/teams', { signal })
export const joinTeam = (gameId: string, teamId: string, pin: string) =>
  request<SessionContext>(base(gameId) + '/teams/' + encodeURIComponent(teamId) + '/join', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
  })
