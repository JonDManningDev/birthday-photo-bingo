export interface Team {
  id: string
  displayName: string
}

export type TeamSession = {
  team: Team & {isHostTeam: boolean}
  game: {id: string, phase: 'before_start' | 'playing' | 'ended'}
  sessionId: string
} & ({boardId: string} | {boardId: null})

export type HostAccess = {hostSessionId: string, expiresAt: string} | null
export type SessionContext = TeamSession & {hostAccess: HostAccess}
export type BoardSession = TeamSession & {boardId: string}

export interface ListedTeam extends Team {
  isHostTeam: boolean
}

export interface Lobby {
  teams: ListedTeam[]
  phase: Phase
  canCreateTeam: boolean
  canClaimHost: boolean
  etag: string | undefined
}

export class TeamAccessError extends Error {}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new TeamAccessError(error.code ?? 'unavailable')
  }
  return response.json()
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  return readJson<T>(await fetch(path, {credentials: 'same-origin', cache: 'no-store', ...options}))
}

export async function readConditional<T extends {sessionId: string}>(
  path: string, sessionId: string, signal: AbortSignal, etag?: string,
) {
  const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', signal,
    headers: etag ? {'If-None-Match': etag} : {},
  })
  if (response.status === 304 && etag) return null
  const data = await readJson<T>(response)
  if (data.sessionId !== sessionId) throw new TeamAccessError('session_changed')
  return {data, etag: response.headers.get('ETag') ?? undefined}
}

const base = (gameId: string) => '/api/games/' + encodeURIComponent(gameId)
export const readCurrentGame = (signal: AbortSignal) =>
  request<{id: string}>('/api/games/current', {signal})
export const readSession = (gameId: string, signal: AbortSignal) =>
  request<SessionContext>(base(gameId) + '/session', { signal })
export async function readLobby(gameId: string, signal: AbortSignal, previous?: Lobby): Promise<Lobby> {
  const response = await fetch(base(gameId) + '/teams', {
    credentials: 'same-origin', cache: 'no-store', signal,
    headers: previous?.etag ? {'If-None-Match': previous.etag} : {},
  })
  if (response.status === 304 && previous?.etag) return previous
  return {...await readJson<Omit<Lobby, 'etag'>>(response), etag: response.headers.get('ETag') ?? undefined}
}
export const createTeam = (gameId: string, displayName: string, pin: string, confirmPin: string) =>
  request<SessionContext>(base(gameId) + '/teams', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({displayName, pin, confirmPin}),
  })
export const revealGuestPin = ({game, team, sessionId}: TeamSession, signal: AbortSignal) =>
  request<{pin: string}>(base(game.id) + '/teams/' + encodeURIComponent(team.id) + '/reveal-pin', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sessionId}), signal,
  })
export const joinTeam = (gameId: string, teamId: string, pin: string) =>
  request<SessionContext>(base(gameId) + '/teams/' + encodeURIComponent(teamId) + '/join', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
  })

export type Phase = SessionContext['game']['phase']

export const previewDeparture = ({game, sessionId}: TeamSession, signal: AbortSignal) =>
  request<{deleteTeam: boolean}>(base(game.id) + '/session/leave-preview', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sessionId}), signal,
  })

export const leaveTeam = ({game, sessionId}: TeamSession, deleteTeam: boolean, signal: AbortSignal) =>
  request<{left: true}>(base(game.id) + '/session/leave', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sessionId, deleteTeam}), signal,
  })

export async function readPhase(gameId: string, sessionId: string, signal: AbortSignal, etag?: string) {
  const response = await fetch(base(gameId) + '/phase', {
    credentials: 'same-origin', cache: 'no-store', signal, headers: etag ? {'If-None-Match': etag} : {},
  })
  if (response.status === 304 && etag) return null
  const data = await readJson<{phase: Phase, startedAt: string | null, endedAt: string | null}>(response)
  if (response.headers.get('X-Team-Session') !== sessionId) throw new TeamAccessError('session_changed')
  return {phase: data.phase, etag: response.headers.get('ETag') ?? undefined}
}
