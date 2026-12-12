import type { Language } from '../team-access/language'
import { TeamAccessError, type SessionContext } from '../team-access/api'

export interface Challenge {
  title: Record<Language, string>
  description: Record<Language, string>
  artworkKey: string
}
export interface BoardSpace {
  bingoLineKeys: string[]
  id: string
  pendingAttemptId: string | null
  processingStatus: string | null
  isScoringEligible: boolean | null
  currentPhotoVersionId: string | null
  position: number
  challenge: Challenge | null
}
export interface TeamBoard {
  openingScore?: {bingoCount: number, bonusPoints: number}
  score: {lineKeys: string[], bingoCount: number, bonusPoints: number, totalPoints: number}
  sessionId: string
  boardId: string
  phase: 'before_start' | 'playing' | 'ended'
  spaces: BoardSpace[]
}

export async function readBoard(gameId: string, session: SessionContext, signal: AbortSignal, etag?: string) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/boards/' + encodeURIComponent(session.boardId)
  const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', signal,
    headers: etag ? {'If-None-Match': etag} : {},
  })
  if (response.status === 304 && etag) return null
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new TeamAccessError(error.code ?? 'unavailable')
  }
  const board: TeamBoard = await response.json()
  if (board.sessionId !== session.sessionId || board.boardId !== session.boardId) throw new TeamAccessError('session_changed')
  return {board, etag: response.headers.get('ETag') ?? undefined}
}
