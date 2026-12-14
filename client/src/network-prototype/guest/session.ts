import { useEffect, useRef, useState } from 'react'
import { connectionResult, type RecordResult } from './results'

export type Trial = {
  runId: string
  scope: string
  signal: AbortSignal
  request: (path: string, options: RequestInit) => Promise<Response>
  record: RecordResult
}

export function useTrial() {
  const [trial, setTrial] = useState<Trial | null>()
  const [missing, setMissing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retries = useRef(0)

  function reconnect() {
    setTrial(undefined)
    setAttempt(value => value + 1)
  }

  useEffect(() => {
    const lifetime = new AbortController()
    let active: Trial | undefined
    let work = new AbortController()
    let checking = false

    function clear() {
      work.abort()
      active = undefined
      setMissing(false)
    }

    function start(runId: string, scope: string): Trial {
      work = new AbortController()
      const {signal} = work
      async function request(path: string, options: RequestInit) {
        const response = await fetch(path, {
          ...options, headers: {...options.headers, 'X-Trial-Scope': scope},
          signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal,
        })
        signal.throwIfAborted()
        if (response.status === 401) {
          clear()
          reconnect()
          signal.throwIfAborted()
        }
        return response
      }
      const record: RecordResult = result => {
        if (signal.aborted) return
        void request('/api/results', {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(result), signal: AbortSignal.timeout(10000),
        }).catch(() => null).then(response => {
          if (!signal.aborted && !response?.ok) setMissing(true)
        })
      }
      return {runId, scope, signal, request, record}
    }

    async function connect() {
      if (checking) return
      checking = true
      try {
        const started = performance.now()
        const response = await fetch('/api/connect', {
          method: 'POST', cache: 'no-store', signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)]),
        })
        const scope = response.headers.get('X-Trial-Scope')
        if (!response.ok || !scope) throw new Error()
        const {runId} = await response.json()
        if (lifetime.signal.aborted) return
        if (active?.scope === scope && active.runId === runId) {
          setTrial({...active})
          return
        }
        clear()
        active = start(runId, scope)
        setTrial(active)
        active.record(connectionResult(performance.now() - started, retries.current))
        retries.current = 0
      } catch {
        if (!lifetime.signal.aborted) {
          clear()
          retries.current++
          setTrial(null)
        }
      } finally {
        checking = false
      }
    }

    void connect()
    const options = {signal: lifetime.signal}
    window.addEventListener('pageshow', event => { if (event.persisted) void connect() }, options)
    window.addEventListener('online', connect, options)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void connect() }, options)
    return () => { lifetime.abort(); work.abort() }
  }, [attempt])

  return {trial, missing, reconnect}
}
