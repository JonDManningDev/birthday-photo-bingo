import { TeamAccessError, type Team } from '../team-access/api'

export interface Standing extends Team {
  bingoCount: number
  bonusPoints: number
  totalPoints: number
  rank: number
}

export interface LeaderboardResponse {
  sessionId: string
  phase: 'before_start' | 'playing' | 'ended'
  standings: Standing[]
}

export async function readLeaderboard(gameId: string, sessionId: string, signal: AbortSignal, etag?: string) {
  const response = await fetch('/api/games/' + encodeURIComponent(gameId) + '/leaderboard', {
    credentials: 'same-origin', cache: 'no-store', signal,
    headers: etag ? {'If-None-Match': etag} : {},
  })
  if (response.status === 304 && etag) return null
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new TeamAccessError(error.code ?? 'unavailable')
  }
  const leaderboard: LeaderboardResponse = await response.json()
  if (leaderboard.sessionId !== sessionId) throw new TeamAccessError('session_changed')
  return {leaderboard, etag: response.headers.get('ETag') ?? undefined}
}
