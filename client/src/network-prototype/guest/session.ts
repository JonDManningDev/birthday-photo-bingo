import { useEffect, useRef, useState } from 'react'
import { runProbe, type ProbeState } from './probe'
import { connectionResult, type RecordResult } from './results'

export type Trial = {
  runId: string
  listener: string
  scope: string
  signal: AbortSignal
  request: (path: string, options: RequestInit) => Promise<Response>
  record: RecordResult
}

export function useTrial() {
  const [trial, setTrial] = useState<Trial>()
  const [connection, setConnection] = useState<'checking' | 'connected' | 'failed'>('checking')
  const check = useRef<() => void>(() => {})
  const [probe, setProbe] = useState<ProbeState>('idle')
  const toggleProbe = useRef<() => void>(() => {})
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    const lifetime = new AbortController()
    let active: Trial | undefined
    let work = new AbortController()
    let checking: AbortController | undefined
    let retries = 0

    let testing: AbortController | undefined
    function clear() {
      testing?.abort()
      testing = undefined
      setProbe('idle')
      work.abort()
      active = undefined
      setMissing(false)
    }

    function start(runId: string, scope: string, listener: string): Trial {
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
          method: 'POST', headers: {'Content-Type': 'application/json', 'X-Trial-Listener': listener},
          body: JSON.stringify(result), signal: AbortSignal.timeout(10000),
        }).catch(() => null).then(response => {
          if (!signal.aborted && !response?.ok) setMissing(true)
        })
      }
      return {runId, scope, listener, signal, request, record}
    }

    toggleProbe.current = () => {
      if (testing) {
        testing.abort()
        testing = undefined
        setProbe('cancelled')
        return
      }
      if (!active) return
      const controller = new AbortController()
      testing = controller
      void runProbe(active, controller.signal, setProbe).then(listener => {
        if (controller.signal.aborted) return
        testing = undefined
        if (listener && active) {
          active = start(active.runId, active.scope, listener)
          setTrial(active)
          setProbe('verified')
        }
      })
    }

    async function connect() {
      if (testing) return
      setProbe('idle')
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
        // The first reply may outlive its listener. Confirm it independently
        // so optional reporting can fail without masking a retired connection.
        const report = connectionResult(performance.now() - started, retries)
        const receipt = await fetch('/api/acknowledge', {
          method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          headers: {'X-Trial-Scope': scope, 'X-Trial-Listener': listener},
        })
        if (signal.aborted) return
        if (receipt.status !== 204) throw new Error()
        if (active?.scope !== scope || active.runId !== runId) {
          clear()
          work = new AbortController()
        }
        // Preserve the session and retry state, but keep each in-flight
        // operation's reporting bound to the listener where it started.
        active = start(runId, scope, listener)
        setTrial(active)
        setConnection('connected')
        active.record(report)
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
    return () => { lifetime.abort(); testing?.abort(); checking?.abort(); work.abort() }
  }, [])

  return {trial, connection, missing, probe, toggleProbe: () => toggleProbe.current(), reconnect: () => check.current()}
}
