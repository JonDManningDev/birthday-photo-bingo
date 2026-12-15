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
  const [trial, setTrial] = useState<Trial>()
  const [connection, setConnection] = useState<'checking' | 'connected' | 'failed'>('checking')
  const check = useRef<() => void>(() => {})
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    const lifetime = new AbortController()
    let active: Trial | undefined
    let work = new AbortController()
    let checking: AbortController | undefined
    let retries = 0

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
          setTrial(undefined)
          void connect()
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
      checking?.abort()
      checking = new AbortController()
      const {signal} = checking
      setConnection('checking')
      try {
        const started = performance.now()
        const response = await fetch('/api/connect', {
          method: 'POST', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        })
        const scope = response.headers.get('X-Trial-Scope')
        const listener = response.headers.get('X-Trial-Listener')
        if (!response.ok || !scope || !listener) throw new Error()
        const {runId} = await response.json()
        if (signal.aborted) return
        // The first reply can arrive after a move, even without an online event.
        // Echo its listener on the existing report before restoring the page.
        const receipt = await fetch('/api/results', {
          method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          headers: {'Content-Type': 'application/json', 'X-Trial-Scope': scope, 'X-Trial-Listener': listener},
          body: JSON.stringify(connectionResult(performance.now() - started, retries)),
        }).catch(() => null)
        if (signal.aborted) return
        if (receipt?.status === 409 || receipt?.status === 401 || (!receipt && active)) throw new Error()
        if (active?.scope !== scope || active.runId !== runId) {
          clear()
          active = start(runId, scope)
        }
        setTrial({...active})
        setConnection('connected')
        if (!receipt?.ok) setMissing(true)
        retries = 0
      } catch {
        if (signal.aborted) return
        retries++
        setConnection('failed')
      }
    }

    check.current = connect
    void connect()
    const options = {signal: lifetime.signal}
    window.addEventListener('pageshow', event => { if (event.persisted) void connect() }, options)
    window.addEventListener('online', connect, options)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void connect() }, options)
    return () => { lifetime.abort(); checking?.abort(); work.abort() }
  }, [])

  return {trial, connection, missing, reconnect: () => check.current()}
}
