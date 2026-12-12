import {readStoredValue, storeValue} from '../storage'
import {useCallback, useEffect, useRef, useState} from 'react'
import type {TeamBoard} from '../board/api'
import {TeamAccessError, type TeamSession} from '../team-access/api'
import {uploadPhoto, type SubmissionScore} from './api'
import {prepareGalleryPhoto} from './preparationQueue'
import {duringTransfer} from './transfer'

export type Draft =
  | {name: string, state: 'queued' | 'preparing' | 'invalid' | 'ready'}
  | {name: string, state: 'decoder', requested: boolean}
interface Selection {
  cancel: AbortController
  requested: boolean
  jpeg?: Blob
  retry?: File
}
export type UploadState = 'decoder' | 'preparing' | 'uploading' | 'processing' | 'after_end' | 'failed' | 'occupied' | 'invalid' | 'too_large' | 'reselect'
interface Attempt {
  id: string
  historical?: boolean
  file?: Blob
  request?: AbortController
  state: UploadState
}

export function usePhotoUploads(gameId: string, session: TeamSession, restoreSession: () => void,
  refreshBoard: (score: SubmissionScore | null) => void) {
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  const selections = useRef(new Map<string, Selection>())
  const [uploads, setUploads] = useState<Record<string, UploadState>>({})
  const [awards, setAwards] = useState<{score: SubmissionScore, presented: () => void}[]>([])
  const award = awards[0]
  const attempts = useRef(new Map<string, Attempt>())
  const scope = [gameId, session.team.id, session.sessionId, ''].join('.')
  const prefix = 'bingo.attempt.v2.' + scope
  const legacyPrefix = 'bingo.attempt.' + scope

  useEffect(() => {
    const jobs = selections.current
    const active = attempts.current
    return () => {
      for (const attempt of active.values()) attempt.request?.abort()
      active.clear()
      for (const job of jobs.values()) job.cancel.abort()
      jobs.clear()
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
      if (!attempt.historical) {
        storeValue(prefix + spaceId, attempt.id)
        storeValue(legacyPrefix + spaceId, null)
      }
      const {state, score} = await duringTransfer(session.sessionId, controller.signal, () =>
        uploadPhoto(gameId, spaceId, attempt.id, attempt.file, reconcile, controller.signal))
      if (controller.signal.aborted) return
      show(state)
      if (state !== 'reselect') {
        delete attempt.file
        const eventKey = score && 'bingo.celebrated.' + scope + score.eventId
        if (!attempt.historical && score && score.pointsEarned > 0 && eventKey && !readStoredValue(eventKey)) {
          // Backgrounded pages and queued dialogs must remain recoverable until shown.
          const presented = () => {
            storeValue(eventKey, 'yes')
            storeValue(prefix + spaceId, null)
          }
          setAwards(current => [...current, {score, presented}])
        } else {
          storeValue((attempt.historical ? legacyPrefix : prefix) + spaceId, null)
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
  }, [gameId, session.sessionId, prefix, legacyPrefix, scope, restoreSession, refreshBoard])

  const recoverBoard = useCallback((board: TeamBoard, resumed: boolean) => {
    for (const space of board.spaces) {
      const selection = selections.current.get(space.id)
      if (space.currentPhotoVersionId && selection) {
        selection.cancel.abort()
        selections.current.delete(space.id)
        setDrafts(current => ({...current, [space.id]: undefined}))
      }
      let attempt = attempts.current.get(space.id)
      if (!attempt) {
        const current = readStoredValue(prefix + space.id)
        const legacy = readStoredValue(legacyPrefix + space.id)
        const id = current ?? legacy ?? space.pendingAttemptId
        if (!id) continue
        // Only already accepted legacy attempts can carry backfilled awards.
        const historical = !current && !!legacy && !!space.currentPhotoVersionId
        attempt = {id, state: 'uploading', historical}
        attempts.current.set(space.id, attempt)
      } else if (!resumed || !['failed', 'reselect', 'uploading'].includes(attempt.state)) {
        continue
      }
      void transfer(space.id, attempt, true)
    }
  }, [prefix, legacyPrefix, transfer])

  function submit(spaceId: string, file?: Blob) {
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

  async function select(spaceId: string, file: File, requested = false) {
    selections.current.get(spaceId)?.cancel.abort()
    const job: Selection = {requested, cancel: new AbortController()}
    selections.current.set(spaceId, job)
    const name = file.name
    setDrafts(current => ({...current, [spaceId]: {name, state: requested ? 'queued' : 'preparing'}}))
    let jpeg: Blob
    try {
      jpeg = await prepareGalleryPhoto(file, job.cancel.signal)
    } catch (error) {
      if (selections.current.get(spaceId) !== job) return
      if (error instanceof Error && error.name === 'HeicDownloadError') {
        job.retry = file
        setDrafts(current => ({...current, [spaceId]: {name, state: 'decoder', requested: job.requested}}))
        return
      }
      selections.current.delete(spaceId)
      setDrafts(current => ({...current, [spaceId]: {name, state: 'invalid'}}))
      return
    }
    if (selections.current.get(spaceId) !== job) return
    if (job.requested) {
      selections.current.delete(spaceId)
      setDrafts(current => ({...current, [spaceId]: undefined}))
      submit(spaceId, jpeg)
    } else {
      job.jpeg = jpeg
      setDrafts(current => ({...current, [spaceId]: {name, state: 'ready'}}))
    }
  }

  function uploadDraft(spaceId: string) {
    const job = selections.current.get(spaceId)
    if (job?.retry) {
      void select(spaceId, job.retry, job.requested)
      return job.requested
    }
    if (!job || job.requested) return false
    job.requested = true
    if (job.jpeg) {
      setDrafts(current => ({...current, [spaceId]: undefined}))
      selections.current.delete(spaceId)
      submit(spaceId, job.jpeg)
    } else {
      setDrafts(current => ({...current, [spaceId]: {name: current[spaceId]!.name, state: 'queued'}}))
    }
    return true
  }

  return {drafts, select, uploadDraft, uploads, submit, recoverBoard, award, dismissAward: () => setAwards(current => current.slice(1))}
}
