import {recoveryPhotos, removePhoto, savePhoto} from './recovery'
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
  completed?: boolean
  file?: Blob
  expiresAt?: number
  expiry?: number
  request?: AbortController
  state: UploadState
}

function discard(attempt: Attempt) {
  window.clearTimeout(attempt.expiry)
  delete attempt.file
  void removePhoto(attempt.id)
}

function retain(attempt: Attempt, jpeg: Blob, expiresAt: number) {
  window.clearTimeout(attempt.expiry)
  attempt.file = jpeg
  attempt.expiresAt = expiresAt
  attempt.expiry = window.setTimeout(() => discard(attempt), Math.max(0, expiresAt - Date.now()))
}

export function usePhotoUploads(gameId: string, session: TeamSession, restoreSession: () => void,
  refreshBoard: (score: SubmissionScore | null) => void) {
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  const selections = useRef(new Map<string, Selection>())
  const [memoryOnly, setMemoryOnly] = useState<Record<string, boolean>>({})
  const [uploads, setUploads] = useState<Record<string, UploadState | undefined>>({})
  const [awards, setAwards] = useState<{score: SubmissionScore, eventKey: string, presented: () => void}[]>([])
  const award = awards[0]
  const attempts = useRef(new Map<string, Attempt>())
  const scope = [gameId, session.team.id, session.sessionId, ''].join('.')
  const prefix = 'bingo.attempt.v2.' + scope
  const replacedPrefix = 'bingo.replaced.' + scope
  const legacyPrefix = 'bingo.attempt.' + scope

  useEffect(() => {
    const jobs = selections.current
    const active = attempts.current
    return () => {
      for (const attempt of active.values()) {
        attempt.request?.abort()
        window.clearTimeout(attempt.expiry)
      }
      active.clear()
      for (const job of jobs.values()) job.cancel.abort()
      jobs.clear()
    }
  }, [])

  const transfer = useCallback(async (spaceId: string, attempt: Attempt, reconcile: boolean, selected?: Blob) => {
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
      const {state: result, score} = await duringTransfer(session.sessionId, attempt.id, controller.signal, async () => {
        if (selected) {
          const expiresAt = Date.now() + 24 * 60 * 60 * 1000
          retain(attempt, selected, expiresAt)
          const saved = await savePhoto({id: attempt.id, scope, spaceId, jpeg: selected, expiresAt})
          controller.signal.throwIfAborted()
          setMemoryOnly(current => ({...current, [spaceId]: !saved}))
        }
        if (attempt.expiresAt && attempt.expiresAt <= Date.now()) discard(attempt)
        return uploadPhoto(gameId, spaceId, attempt.id, attempt.file, reconcile, controller.signal, session.sessionId)
      })
      if (controller.signal.aborted) return
      // A teammate can win before the original grant ever reaches the server.
      const state = result === 'reselect' && attempt.completed ? 'occupied' : result
      show(state)
      if (state !== 'reselect') {
        discard(attempt)
        storeValue(replacedPrefix + spaceId, null)
        const eventKey = score && 'bingo.celebrated.' + scope + score.eventId
        if (!attempt.historical && score && score.pointsEarned > 0 && eventKey && !readStoredValue(eventKey)) {
          // Backgrounded pages and queued dialogs must remain recoverable until shown.
          const presented = () => {
            storeValue(eventKey, 'yes')
            storeValue(prefix + spaceId, null)
          }
          setAwards(current => [...current, {score, eventKey, presented}])
        } else {
          storeValue((attempt.historical ? legacyPrefix : prefix) + spaceId, null)
        }
        refreshBoard(score)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const code = error instanceof TeamAccessError ? error.message : ''
      if (['session_expired', 'session_required', 'session_changed', 'space_forbidden'].includes(code)) {
        discard(attempt)
        restoreSession()
      } else if (code === 'invalid_image' || code === 'image_too_large') {
        discard(attempt)
        show(code === 'invalid_image' ? 'invalid' : 'too_large')
      } else if (['attempt_conflict', 'free_space', 'before_start', 'invalid_request'].includes(code) ||
        (error instanceof DOMException && error.name === 'NotReadableError')) {
        discard(attempt)
        storeValue(prefix + spaceId, null)
        show('reselect')
      } else {
        show('failed')
      }
    } finally {
      if (attempt.request === controller) delete attempt.request
    }
  }, [gameId, session.sessionId, prefix, replacedPrefix, legacyPrefix, scope, restoreSession, refreshBoard])

  const recoverBoard = useCallback(async (board: TeamBoard, resumed: boolean, signal: AbortSignal) => {
    const saved = resumed ? await recoveryPhotos(gameId, scope) : undefined
    if (signal.aborted) return
    for (const space of board.spaces) {
      const selection = selections.current.get(space.id)
      if (space.currentPhotoVersionId && selection) {
        selection.cancel.abort()
        selections.current.delete(space.id)
        setDrafts(current => ({...current, [space.id]: undefined}))
      }
      let attempt = attempts.current.get(space.id)
      // A normal board refresh can reveal a winner before a reconnect.
      // Keep the receipt marker because it may be our own lost reply.
      if (!attempt) {
        const current = readStoredValue(prefix + space.id)
        const legacy = readStoredValue(legacyPrefix + space.id)
        const photo = saved?.get(space.id)
        const id = current ?? photo?.id ?? legacy ?? space.pendingAttemptId
        if (!id || (!space.currentPhotoVersionId && (selection || id === readStoredValue(replacedPrefix + space.id)))) continue
        // Only already accepted legacy attempts can carry backfilled awards.
        const historical = !current && !!legacy && !!space.currentPhotoVersionId
        attempt = {id, state: 'uploading', historical}
        if (photo?.id === id) {
          if (space.currentPhotoVersionId) discard(attempt)
          else retain(attempt, photo.jpeg, photo.expiresAt)
        }
        attempts.current.set(space.id, attempt)
      } else {
        if (space.currentPhotoVersionId && attempt.file) discard(attempt)
        if (space.currentPhotoVersionId && attempt.request && !attempt.completed) {
          // Stop a delayed grant or PUT. The winner may be our own attempt
          // with a lost reply, so check its receipt without sending bytes.
          attempt.request.abort()
          delete attempt.request
        } else if (!resumed || !['failed', 'reselect', 'uploading'].includes(attempt.state)) continue
      }
      attempt.completed = !!space.currentPhotoVersionId
      void transfer(space.id, attempt, true)
    }
  }, [prefix, replacedPrefix, legacyPrefix, transfer, scope, gameId])

  function submit(spaceId: string, file?: Blob) {
    if (file) {
      const attempt: Attempt = {id: crypto.randomUUID(), state: 'uploading'}
      attempts.current.set(spaceId, attempt)
      void transfer(spaceId, attempt, false, file)
    } else {
      const attempt = attempts.current.get(spaceId)
      if (attempt) void transfer(spaceId, attempt, true)
    }
  }

  async function select(spaceId: string, file: File, requested = false) {
    const previous = attempts.current.get(spaceId)
    if (previous) {
      // Retaking withdraws the old submission even if the server still lists
      // its staged bytes. Keep its receipt recoverable if it already committed.
      previous.request?.abort()
      discard(previous)
      attempts.current.delete(spaceId)
      storeValue(replacedPrefix + spaceId, previous.id)
      setUploads(current => ({...current, [spaceId]: undefined}))
      setMemoryOnly(current => ({...current, [spaceId]: false}))
    }
    selections.current.get(spaceId)?.cancel.abort()
    const job: Selection = {requested, cancel: new AbortController()}
    selections.current.set(spaceId, job)
    const name = file.name
    setDrafts(current => ({...current, [spaceId]: {name, state: requested ? 'queued' : 'preparing'}}))
    let jpeg: Blob
    try {
      jpeg = (await prepareGalleryPhoto(file, job.cancel.signal)).jpeg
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

  const warn = Object.entries(uploads).some(([id, state]) => memoryOnly[id] && (state === 'uploading' || state === 'failed'))
  const dismissAward = useCallback(() => setAwards(current => current.slice(1)), [])
  return {warn, drafts, select, uploadDraft, uploads, submit, recoverBoard, award, dismissAward}
}
