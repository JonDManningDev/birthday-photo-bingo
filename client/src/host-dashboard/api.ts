import type {LeaderboardResponse} from '../leaderboard/api'
import {readConditional, request, TeamAccessError, type Team} from '../team-access/api'
import type {Language} from '../team-access/language'

type Counts = {accepted: number, outstanding: number, processing: number, failed: number, late: number}

export interface Dashboard extends LeaderboardResponse {
  hostExpiresAt: string
  counts: Counts
  teams: (Team & {
    joined: boolean, competes: boolean, counts: Counts,
    attention: {challenge: Record<Language, string>, status: 'outstanding' | 'processing' | 'failed'}[],
  })[]
}

export async function readDashboard(gameId: string, sessionId: string, expiresAt: string, signal: AbortSignal, etag?: string) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/host/dashboard'
  const result = await readConditional<Dashboard>(path, sessionId, signal, etag)
  if (result && result.data.hostExpiresAt !== expiresAt) throw new TeamAccessError('host_access_required')
  return result
}

export async function confirmEnd(gameId: string, sessionId: string, signal: AbortSignal) {
  const result = await request<{sessionId: string, endedAt: string}>('/api/games/' + encodeURIComponent(gameId) + '/host/end',
    {method: 'POST', signal})
  if (result.sessionId !== sessionId) throw new TeamAccessError('session_changed')
}
