import {readConditional, request, TeamAccessError, type Phase, type Team} from '../team-access/api'

export interface Readiness {
  sessionId: string
  phase: Phase
  hostTeamCompetes: boolean
  teams: (Team & {isHostTeam: boolean, hasPin: boolean, competes: boolean})[]
  competitorCount: number
  challengeCount: number
  requiredCount: number
  targetSize: number
  blockers: ('no_competitors' | 'missing_pin' | 'empty_pool' | 'too_many_required' | 'existing_boards')[]
}

const base = (gameId: string) => '/api/games/' + encodeURIComponent(gameId) + '/host/'

export const readReadiness = (gameId: string, sessionId: string, signal: AbortSignal, etag?: string) =>
  readConditional<Readiness>(base(gameId) + 'readiness', sessionId, signal, etag)

export async function confirmStart(gameId: string, sessionId: string, hostTeamCompetes: boolean, signal: AbortSignal) {
  const data = await request<{sessionId: string, startedAt: string}>(base(gameId) + 'start', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({hostTeamCompetes}), signal,
  })
  if (data.sessionId !== sessionId) throw new TeamAccessError('session_changed')
}

export async function saveParticipation(gameId: string, sessionId: string, hostTeamCompetes: boolean, signal: AbortSignal) {
  const data = await request<Readiness>(base(gameId) + 'participation', {
    method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({hostTeamCompetes}), signal,
  })
  if (data.sessionId !== sessionId) throw new TeamAccessError('session_changed')
  return data
}
