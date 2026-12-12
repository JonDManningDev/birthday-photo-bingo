import type { ScoreTotals } from '../score'
import { readConditional, type Team } from '../team-access/api'

export interface Standing extends Team, ScoreTotals {
  rank: number
}

export interface LeaderboardResponse {
  sessionId: string
  phase: 'before_start' | 'playing' | 'ended'
  standings: Standing[]
}

export async function readLeaderboard(gameId: string, sessionId: string, signal: AbortSignal, etag?: string) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/leaderboard'
  const result = await readConditional<LeaderboardResponse>(path, sessionId, signal, etag)
  return result && {leaderboard: result.data, etag: result.etag}
}
