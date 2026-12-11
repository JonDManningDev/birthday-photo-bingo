import { TeamAccessError } from '../team-access/api'

export interface AcceptedReceipt {
  state: 'accepted'
  attemptId: string
  boardSpaceId: string
  photoVersionId: string
  acceptedAt: string
  isScoringEligible: boolean
}

type Acceptance = AcceptedReceipt | {state: 'occupied', photoVersionId: string}

export async function acceptPhoto(path: string, signal: AbortSignal): Promise<Acceptance> {
  const reply = await fetch(path + '/accept', {method: 'POST', credentials: 'same-origin', cache: 'no-store', signal})
  if (!reply.ok) throw new TeamAccessError((await reply.json()).code)
  return reply.json()
}

export async function uploadPhoto(gameId: string, boardSpaceId: string, attemptId: string, file: File, signal: AbortSignal) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/photo-upload-attempts/' + encodeURIComponent(attemptId)
  const begin = await fetch(path, {method: 'PUT', credentials: 'same-origin', cache: 'no-store', signal,
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify({boardSpaceId}),
  })
  if (!begin.ok) throw new TeamAccessError((await begin.json()).code)
  let result = await begin.json() as Acceptance | {state: 'upload_required', attemptId: string, uploadUrl: string}
  if (result.state === 'upload_required') {
    if (result.attemptId !== attemptId) throw new Error('Attempt changed')
    const put = await fetch(result.uploadUrl, {method: 'PUT', body: file, credentials: 'omit', signal})
    if (!put.ok) throw new Error('Transfer failed')
    result = await acceptPhoto(path, signal)
  }
  if (result.state === 'occupied') return 'occupied'
  if (result.state !== 'accepted' || result.attemptId !== attemptId || result.boardSpaceId !== boardSpaceId) {
    throw new Error('Receipt does not match this upload')
  }
  return result.isScoringEligible ? 'processing' : 'after_end'
}
