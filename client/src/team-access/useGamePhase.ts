import { useCallback, useEffect, useRef, useState } from 'react'
import { TeamAccessError, readPhase, readSession, type Phase, type TeamSession, type SessionContext } from './api'

export function useGamePhase({gameId, session, active, restoreSession}: {
  gameId: string, session: TeamSession, active: boolean, restoreSession: (session?: SessionContext) => void,
}) {
  const [failed, setFailed] = useState(false)
  const refresh = useRef<() => void>(undefined)
  const [ended, setEnded] = useState(false)
  const phase = ended ? 'ended' : session.game.phase
  const sessionId = session.sessionId
  const etag = useRef<string | undefined>(undefined)
  const observePhase = useCallback((current: Phase) => {
    if (session.game.phase === 'before_start' && current !== 'before_start') restoreSession()
    else if (current === 'ended') setEnded(true)
  }, [session.game.phase, restoreSession])

  useEffect(() => {
    if (!active || phase === 'ended') return
    let request: AbortController | undefined
    const interval = phase === 'before_start' ? 5000 : 15000
    let delay = interval
    let timer: number | undefined
    // TeamAccess already reads the current phase with the session on return.
    function schedule() {
      window.clearTimeout(timer)
      request?.abort()
      delay = interval
      if (document.visibilityState === 'visible') timer = window.setTimeout(check, delay)
    }
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('online', schedule)
    window.addEventListener('pageshow', schedule)
    schedule()
    refresh.current = check
    async function check() {
      window.clearTimeout(timer)
      const controller = new AbortController()
      request = controller
      setFailed(false)
      try {
        const result = await readPhase(gameId, sessionId, controller.signal, etag.current)
        if (controller.signal.aborted) return
        if (result && phase === 'before_start' && result.phase !== phase) {
          // Only cache a validator after the corresponding view can be shown.
          const resolved = await readSession(gameId, controller.signal)
          if (!controller.signal.aborted) restoreSession(resolved)
          return
        }
        if (result) {
          etag.current = result.etag
          observePhase(result.phase)
          if (result.phase !== phase) return
        }
        delay = interval
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_expired', 'session_required', 'session_changed'].includes(error.message)) {
          restoreSession()
          return
        }
        setFailed(true)
        delay = Math.min(60000, delay * 2)
      }
      timer = window.setTimeout(check, delay)
    }
    return () => {
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('online', schedule)
      window.removeEventListener('pageshow', schedule)
      window.clearTimeout(timer)
      request?.abort()
      refresh.current = undefined
    }
  }, [gameId, sessionId, phase, active, observePhase, restoreSession])
  return {phase, observePhase, failed: active && phase !== 'ended' && failed, retry: () => refresh.current?.()}
}
