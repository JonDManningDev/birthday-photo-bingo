import { readConditional, TeamAccessError } from '../team-access/api'
import type { LineKey } from '../score'

export interface LogEntry {
  id: string
  type: 'start' | 'end' | 'opening' | 'walk_in' | 'upload' | 'submission' | 'late'
    | 'processing_failed' | 'processing_retried' | 'processing_completed'
  occurredAt: string
  hostSessionId?: string | null
  team?: string
  challenge?: {en: string, es: string}
  photoVersionId?: string
  processingStatus?: 'pending' | 'failed' | 'ready'
  score?: {lineKeys: LineKey[], milestones: number[], pointsEarned: number}
}

interface GameLogResponse {
  sessionId: string
  hostExpiresAt: string
  entries: LogEntry[]
}

const path = (gameId: string) => '/api/games/' + encodeURIComponent(gameId) + '/host/log'

export function logPhotoPath(gameId: string, photoVersionId: string) {
  return path(gameId) + '/photos/' + encodeURIComponent(photoVersionId)
}

export async function readGameLog(gameId: string, sessionId: string, expiresAt: string, signal: AbortSignal, etag?: string) {
  const result = await readConditional<GameLogResponse>(path(gameId), sessionId, signal, etag)
  if (result && result.data.hostExpiresAt !== expiresAt) throw new TeamAccessError('host_access_required')
  return result
}
