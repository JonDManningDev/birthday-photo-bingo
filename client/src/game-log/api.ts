import { hostRead, hostPath } from '../host-access/api'
import type { LineKey } from '../score'

export interface LogEntry {
  id: string
  type: 'start' | 'end' | 'opening' | 'walk_in' | 'upload' | 'submission' | 'late'
    | 'processing_failed' | 'processing_retried' | 'processing_completed'
  occurredAt: string
  hostSessionId?: string | null
  teamId?: string
  team?: string
  challenge?: {en: string, es: string}
  photoVersionId?: string
  processingStatus?: 'pending' | 'failed' | 'ready'
  thumbnailOnly?: boolean
  score?: {lineKeys: LineKey[], milestones: number[], pointsEarned: number}
}

export const readGameLog = hostRead<{entries: LogEntry[]}>('log')

export function logPhotoPath(gameId: string, photoVersionId: string) {
  return hostPath(gameId) + 'log/photos/' + encodeURIComponent(photoVersionId)
}
