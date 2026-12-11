import { TeamAccessError } from '../team-access/api'

export async function uploadPhoto(gameId: string, boardSpaceId: string, attemptId: string, file: File, signal: AbortSignal) {
  const path = '/api/games/' + encodeURIComponent(gameId) + '/photo-upload-attempts/' + encodeURIComponent(attemptId)
  const begin = await fetch(path, {method: 'PUT', credentials: 'same-origin', cache: 'no-store', signal,
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify({boardSpaceId}),
  })
  if (!begin.ok) throw new TeamAccessError((await begin.json()).code)
  const result = await begin.json() as {state: 'occupied', photoVersionId: string} |
    {state: 'upload_required', attemptId: string, uploadUrl: string}
  if (result.state === 'occupied') return result.state
  if (result.attemptId !== attemptId) throw new Error('Attempt changed')
  const put = await fetch(result.uploadUrl, {method: 'PUT', body: file, credentials: 'omit', signal})
  if (!put.ok) throw new Error('Transfer failed')
  return 'staged'
}
