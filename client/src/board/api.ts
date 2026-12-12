import type { LineKey, ScoreTotals } from '../score'
import type { Language } from '../team-access/language'
import { readConditional, TeamAccessError, type BoardSession } from '../team-access/api'

export interface Challenge {
  title: Record<Language, string>
  description: Record<Language, string>
  artworkKey: string
}
export interface BoardSpace {
  bingoLineKeys: LineKey[]
  id: string
  pendingAttemptId: string | null
  processingStatus: string | null
  galleryAvailable: boolean
  isScoringEligible: boolean | null
  currentPhotoVersionId: string | null
  position: number
  challenge: Challenge | null
}
export interface TeamBoard {
  openingScore?: {bingoCount: number, bonusPoints: number}
  score: ScoreTotals & {lineKeys: LineKey[]}
  sessionId: string
  boardId: string
  phase: 'before_start' | 'playing' | 'ended'
  spaces: BoardSpace[]
}

export async function readBoard(gameId: string, session: BoardSession, signal: AbortSignal, etag?: string) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/boards/' + encodeURIComponent(session.boardId)
  const result = await readConditional<TeamBoard>(path, session.sessionId, signal, etag)
  if (!result) return null
  if (result.data.boardId !== session.boardId) throw new TeamAccessError('session_changed')
  return {board: result.data, etag: result.etag}
}
