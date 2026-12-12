import {readStoredValue, storeValue} from '../storage'
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import type {TeamBoard} from '../board/api'
import {TeamAccessError, type SessionContext} from '../team-access/api'
import {uploadPhoto, type SubmissionScore} from './api'

export type UploadState = 'uploading' | 'processing' | 'after_end' | 'failed' | 'occupied' | 'invalid' | 'too_large' | 'reselect'
interface Attempt {
  id: string
  file?: File
  request?: AbortController
  state: UploadState
}

export function usePhotoUploads(gameId: string, session: SessionContext, restoreSession: () => void,
  refreshBoard: (score: SubmissionScore | null) => void) {
  const [uploads, setUploads] = useState<Record<string, UploadState>>({})
  const [awards, setAwards] = useState<{score: SubmissionScore, attemptKey: string, eventKey: string}[]>([])
  const award = awards[0]
  const attempts = useRef(new Map<string, Attempt>())
  const scope = [gameId, session.team.id, session.sessionId, ''].join('.')
  const prefix = 'bingo.attempt.' + scope

  // A second receipt can arrive before the first popup closes. Keep its attempt recoverable until shown.
  useLayoutEffect(() => {
    if (!award) return
    storeValue(award.eventKey, 'yes')
    storeValue(award.attemptKey, null)
  }, [award])

  useEffect(() => {
    const active = attempts.current
    return () => {
      for (const attempt of active.values()) attempt.request?.abort()
      active.clear()
    }
  }, [])

  const transfer = useCallback(async (spaceId: string, attempt: Attempt, reconcile: boolean) => {
    if (attempt.request) return
    const controller = new AbortController()
    attempt.request = controller
    function show(state: UploadState) {
      attempt.state = state
      setUploads(current => ({...current, [spaceId]: state}))
    }
    show('uploading')
    try {
      storeValue(prefix + spaceId, attempt.id)
      const {state, score} = await uploadPhoto(gameId, spaceId, attempt.id, attempt.file, reconcile, controller.signal)
      if (controller.signal.aborted) return
      show(state)
      if (state !== 'reselect') {
        delete attempt.file
        const eventKey = score && 'bingo.celebrated.' + scope + score.eventId
        if (score && score.pointsEarned > 0 && eventKey && !readStoredValue(eventKey)) {
          setAwards(current => [...current, {score, attemptKey: prefix + spaceId, eventKey}])
        } else {
          storeValue(prefix + spaceId, null)
        }
        refreshBoard(score)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const code = error instanceof TeamAccessError ? error.message : ''
      if (['session_expired', 'session_required', 'space_forbidden'].includes(code)) {
        restoreSession()
      } else if (code === 'invalid_image' || code === 'image_too_large') {
        delete attempt.file
        show(code === 'invalid_image' ? 'invalid' : 'too_large')
      } else if (error instanceof DOMException && error.name === 'NotReadableError') {
        delete attempt.file
        show('reselect')
      } else {
        show('failed')
      }
    } finally {
      if (attempt.request === controller) delete attempt.request
    }
  }, [gameId, prefix, scope, restoreSession, refreshBoard])

  const recoverBoard = useCallback((board: TeamBoard, resumed: boolean) => {
    for (const space of board.spaces) {
      let attempt = attempts.current.get(space.id)
      if (!attempt) {
        const id = readStoredValue(prefix + space.id) ?? space.pendingAttemptId
        if (!id) continue
        attempt = {id, state: 'uploading'}
        attempts.current.set(space.id, attempt)
      } else if (!resumed || !['failed', 'reselect', 'uploading'].includes(attempt.state)) {
        continue
      }
      void transfer(space.id, attempt, true)
    }
  }, [prefix, transfer])

  function submit(spaceId: string, file?: File) {
    let attempt = attempts.current.get(spaceId)
    if (attempt?.request) return
    if (!attempt || attempt.state === 'invalid' || attempt.state === 'too_large') {
      if (!file) return
      attempt = {id: crypto.randomUUID(), state: 'uploading', file}
      attempts.current.set(spaceId, attempt)
      void transfer(spaceId, attempt, false)
      return
    }
    if (file) attempt.file = file
    void transfer(spaceId, attempt, true)
  }
  return {uploads, submit, recoverBoard, award: award?.score, dismissAward: () => setAwards(current => current.slice(1))}
}
