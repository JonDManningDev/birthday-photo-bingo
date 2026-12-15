import type { Trial } from './session'

export type ProbeState = 'idle' | 'starting' | 'armed' | 'retrying' | 'verified' | 'failed' | 'cancelled' | 'expired'

export async function runProbe(trial: Trial, signal: AbortSignal, update: (state: ProbeState) => void) {
  const {runId, listener} = trial
  const test = crypto.randomUUID()
  let marker: string | undefined
  function post(path: string, timeout: AbortSignal, data: object = {}) {
    return trial.request('/api/probe/' + path, {
      method: 'POST', cache: 'no-store', signal: timeout,
      headers: {'Content-Type': 'application/json', 'X-Trial-Listener': listener,
        ...(path === 'challenge' && marker && {'X-Probe-Marker': marker})},
      body: JSON.stringify({test, runId, ...data}),
    })
  }

  update('starting')
  const arm = () => post('arm', AbortSignal.any([signal, AbortSignal.timeout(3000)])).catch(() => null)
  let response = await arm()
  if (!response && !signal.aborted) response = await arm()
  const events: {kind: string, atMs: number}[] = []
  let offset = 0
  function cancel() {
    return post('cancel', AbortSignal.timeout(2500), {events, offset}).catch(() => {})
  }
  if (signal.aborted) {
    void cancel()
    return
  }
  if (response?.status !== 204) {
    if (!response) await cancel()
    if (signal.aborted) return
    update('failed')
    return
  }
  update('armed')
  const start = performance.now()
  const limit = Date.now() + 900000
  let sequence = 0
  let current: AbortController | undefined
  let wake: (() => void) | undefined
  function record(kind: string) {
    events.push({kind, atMs: Math.round(performance.now() - start)})
  }
  function visibility() {
    record(document.hidden ? 'hidden' : 'visible')
    if (document.hidden) current?.abort()
    wake?.()
  }
  function stop() {
    wake?.()
    cancel()
  }
  signal.addEventListener('abort', stop)
  document.addEventListener('visibilitychange', visibility)
  if (document.hidden) visibility()
  try {
    let next = start
    while (!signal.aborted && Date.now() < limit && sequence < 1800 && offset + events.length < 4998) {
      if (document.hidden || performance.now() < next) {
        const delay = document.hidden ? limit - Date.now() : next - performance.now()
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, delay)
          wake = () => { clearTimeout(timer); resolve() }
        })
        continue
      }
      next = performance.now() + 1000
      current = new AbortController()
      const timeout = AbortSignal.timeout(2500)
      const attempt = AbortSignal.any([signal, current.signal, timeout])
      sequence++
      record('attempt')
      try {
        const count = events.length
        const response = await post('challenge', attempt, {sequence, offset, events})
        attempt.throwIfAborted()
        if (response.status === 410) {
          update('cancelled')
          return
        }
        if ([403, 409].includes(response.status)) {
          update('failed')
          return
        }
        if (!response.ok) throw new Error()
        const challenge = await response.json()
        attempt.throwIfAborted()
        if (challenge.test !== test || challenge.runId !== runId || challenge.sequence !== sequence || !challenge.nonce) {
          throw new Error()
        }
        marker = challenge.marker
        offset += count
        events.splice(0, count)
        const receipt = await post('acknowledge', attempt, {sequence, nonce: challenge.nonce})
        if (!receipt.ok) throw new Error()
        const ack = await receipt.json()
        attempt.throwIfAborted()
        if (ack.test !== test || ack.runId !== runId || ack.sequence !== sequence || ack.nonce !== challenge.nonce
          || !ack.listener || ack.listener !== challenge.listener) throw new Error()
        if (ack.destination) {
          // A delayed receipt can itself outlive the destination. Verify
          // that listener once more before displaying guest success.
          const check = await trial.request('/api/acknowledge', {
            method: 'POST', signal: attempt, headers: {'X-Trial-Listener': ack.listener},
          })
          attempt.throwIfAborted()
          if (check.status !== 204) {
            update('failed')
            return
          }
          return ack.listener as string
        }
        update('armed')
      } catch {
        if (signal.aborted) return
        record(timeout.aborted ? 'timeout' : 'failed')
        update('retrying')
      }
    }
    if (!signal.aborted) {
      await cancel()
      if (!signal.aborted) update('expired')
    }
  } finally {
    signal.removeEventListener('abort', stop)
    document.removeEventListener('visibilitychange', visibility)
  }
}
