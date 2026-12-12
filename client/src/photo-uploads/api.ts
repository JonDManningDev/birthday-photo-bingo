import type { LineKey, ScoreTotals } from '../score'
import {TeamAccessError} from '../team-access/api'

export interface SubmissionScore extends ScoreTotals {
  eventId: string
  lineKeys: LineKey[]
  bingoCounts: number[]
  milestones: number[]
  pointsEarned: number
}

interface AcceptedReceipt {
  state: 'accepted'
  attemptId: string
  boardSpaceId: string
  photoVersionId: string
  acceptedAt: string
  isScoringEligible: boolean
  score: SubmissionScore | null
}

type Receipt = AcceptedReceipt | {state: 'occupied', photoVersionId: string}
type Grant = {state: 'upload_required', attemptId: string, uploadUrl: string}
type Staged = {state: 'staged', attemptId: string}
type Status = Receipt | {state: 'upload_required' | 'staged', attemptId: string}

export async function uploadPhoto(gameId: string, boardSpaceId: string, attemptId: string,
  file: Blob | undefined, reconcile: boolean, signal: AbortSignal, sessionId: string) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/photo-upload-attempts/' + encodeURIComponent(attemptId)
  async function request<T>(suffix: string, options?: RequestInit): Promise<T> {
    const headers = new Headers(options?.headers)
    headers.set('X-Team-Session', sessionId)
    const reply = await fetch(path + suffix, {credentials: 'same-origin', cache: 'no-store', signal, ...options, headers})
    if (!reply.ok) throw new TeamAccessError((await reply.json()).code)
    return reply.json()
  }
  function completed(receipt: Receipt) {
    if (receipt.state === 'occupied') return {state: 'occupied', score: null} as const
    if (receipt.attemptId !== attemptId || receipt.boardSpaceId !== boardSpaceId) throw new Error('Receipt mismatch')
    return {state: receipt.isScoringEligible ? 'processing' : 'after_end', score: receipt.score} as const
  }
  async function recover() {
    let status: Status
    try {
      status = await request<Status>('')
    } catch (error) {
      if (error instanceof TeamAccessError && error.message === 'attempt_not_found') return
      throw error
    }
    if (status.state === 'accepted' || status.state === 'occupied') return completed(status)
    if (status.attemptId !== attemptId) throw new Error('Attempt mismatch')
    if (status.state === 'staged') return completed(await request<Receipt>('/accept', {method: 'POST'}))
  }
  if (reconcile) {
    const result = await recover()
    if (result) return result
  }
  if (!file) return {state: 'reselect', score: null} as const
  // Garage and S3 can reject an expired signature with either 400 or 403.
  // Check whether bytes already arrived before renewing the first rejected grant.
  for (let grant = 0; grant < 2; grant++) {
    const begin = await request<Grant | Staged | Receipt>('', {method: 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({boardSpaceId})})
    if (begin.state === 'accepted' || begin.state === 'occupied') return completed(begin)
    if (begin.attemptId !== attemptId) throw new Error('Attempt mismatch')
    if (begin.state === 'staged') return completed(await request<Receipt>('/accept', {method: 'POST'}))
    const put = await fetch(begin.uploadUrl, {method: 'PUT', body: file, credentials: 'omit', signal})
    if (put.ok) return completed(await request<Receipt>('/accept', {method: 'POST'}))
    if (grant || ![400, 403].includes(put.status)) break
    const result = await recover()
    if (result) return result
  }
  throw new Error('Transfer failed')
}
