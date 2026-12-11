import { useEffect, useRef, useState } from 'react'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { uploadPhoto } from './api'

export type UploadState = 'uploading' | 'processing' | 'after_end' | 'failed' | 'occupied'

export function usePhotoUploads(gameId: string, session: SessionContext, restoreSession: () => void) {
  const [uploads, setUploads] = useState<Record<string, UploadState>>({})
  const requests = useRef(new Map<string, AbortController>())
  useEffect(() => {
    const active = requests.current
    return () => {
      for (const request of active.values()) request.abort()
      active.clear()
    }
  }, [])
  async function submit(spaceId: string, file: File) {
    if (requests.current.has(spaceId)) return
    const controller = new AbortController()
    requests.current.set(spaceId, controller)
    const set = (state: UploadState) => setUploads(current => ({...current, [spaceId]: state}))
    set('uploading')
    try {
      const key = ['bingo.attempt', gameId, session.team.id, session.sessionId, spaceId].join('.')
      const id = localStorage.getItem(key) ?? crypto.randomUUID()
      localStorage.setItem(key, id)
      const result = await uploadPhoto(gameId, spaceId, id, file, controller.signal)
      if (!controller.signal.aborted) set(result)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof TeamAccessError && ['session_expired', 'session_required', 'space_forbidden'].includes(error.message)) {
        restoreSession()
      } else {
        set('failed')
      }
    } finally {
      requests.current.delete(spaceId)
    }
  }
  return {uploads, submit}
}
