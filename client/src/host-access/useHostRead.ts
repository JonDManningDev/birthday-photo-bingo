import {useEffect, useEffectEvent, useRef, useState} from 'react'
import {TeamAccessError, type Phase} from '../team-access/api'
import type {Language} from '../team-access/language'
import type {HostScope} from './api'

export interface HostView {
  scope: HostScope
  language: Language
  closeHost: () => void
  restoreSession: () => void
  phase: Phase
  observePhase: (phase: Phase) => void
}

type Read<T> = (scope: HostScope, signal: AbortSignal, etag?: string) =>
  Promise<{data: T, etag: string | undefined} | null>

// Each view is keyed by host session. Keep the validator and its data together across 304s.
export function useHostRead<T>(view: HostView, read: Read<T>, paused: boolean, onData?: (data: T) => void, poll = true) {
  const {scope: {gameId, sessionId, hostSessionId}, phase, closeHost, restoreSession} = view
  const [data, setData] = useState<T>()
  const etag = useRef<string>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const receive = useEffectEvent((value: T) => onData?.(value))

  function handleAccessError(error: unknown) {
    if (!(error instanceof TeamAccessError)) return false
    if (error.message === 'host_access_required') closeHost()
    else if (['session_required', 'session_expired', 'session_changed', 'already_started', 'before_start'].includes(error.message)) restoreSession()
    else return false
    return true
  }
  const handleReadError = useEffectEvent(handleAccessError)

  useEffect(() => {
    if (paused) return
    const controller = new AbortController()
    const {signal} = controller
    let timer: number | undefined
    let delay = 5000
    function stop() {
      controller.abort()
      window.clearTimeout(timer)
    }
    function resume() {
      if (document.visibilityState !== 'visible') stop()
      else setReload(value => value + 1)
    }
    async function refresh() {
      try {
        const result = await read({gameId, sessionId, hostSessionId}, signal, etag.current)
        if (signal.aborted) return
        if (result) {
          etag.current = result.etag
          setData(result.data)
          receive(result.data)
        }
        setFailed(false)
        delay = 5000
      } catch (error) {
        if (signal.aborted || handleReadError(error)) return
        setFailed(true)
        delay = Math.min(60_000, delay * 2)
      }
      if (poll && phase !== 'ended') timer = window.setTimeout(refresh, delay)
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    if (document.visibilityState === 'visible') void refresh()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [gameId, sessionId, hostSessionId, phase, read, paused, reload, poll])

  function replaceData(next?: T) {
    etag.current = undefined
    setData(next)
  }
  return {data, failed, retry: () => setReload(value => value + 1), replaceData, handleAccessError}
}
