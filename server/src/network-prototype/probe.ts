import { randomUUID } from 'node:crypto'
import type { Move } from './move.js'
import type { GuestSession } from './service.js'

export type Probe = {test: string, runId: string}
export type Attempt = Probe & {sequence: number}
export type Receipt = Attempt & {nonce: string}

type Sample = {kind: 'attempt' | 'failed' | 'timeout' | 'hidden' | 'visible', atMs: number}
export type History = {offset: number, events: Sample[]}
export type ProbeEvidence = {
  number: number
  acknowledgedMs: number | null
  interruption?: 'suspended' | 'gap' | 'missing'
  firstBuffered?: number
  state: 'armed' | 'verified' | 'cancelled' | 'expired' | 'superseded'
  events: (Sample & {intervalMs?: number, missed?: number, receivedMs?: number})[]
}
type Armed = {
  owner: GuestSession
  test: string
  baseline: Move
  expires: number
  sequence: number
  previous?: number
  evidence: ProbeEvidence
  dispatch?: {move: Move, atMs: number}
  challenge?: {move: Move, nonce: string, destination: boolean, expires: number}
}

// The phone buffers samples until a reply arrives. A lost reply resends
// the same prefix, even when the host already recorded those attempts.
function append(active: Armed, history: History) {
  const {events} = active.evidence
  if (history.offset > events.length || history.offset + history.events.length > 5000) return false
  for (const sample of history.events.slice(events.length - history.offset)) {
    if (sample.kind === 'attempt') {
      const intervalMs = sample.atMs - (active.previous ?? sample.atMs)
      active.previous = sample.atMs
      events.push({...sample, intervalMs, missed: Math.max(0, Math.floor(intervalMs / 1000) - 1)})
    } else events.push(sample)
  }
  return true
}

export class ConnectionProbe {
  #armed?: Armed
  #number = 0

  get status() {
    const active = this.#armed
    if (active && active.evidence.state === 'armed' && active.expires <= performance.now()) active.evidence.state = 'expired'
    return active?.evidence
  }

  arm(owner: GuestSession, test: string, baseline: Move) {
    if (this.status?.state === 'armed') return false
    this.#armed = {owner, test, baseline, expires: performance.now() + 900000, sequence: 0,
      evidence: {state: 'armed', number: ++this.#number, events: [], acknowledgedMs: null}}
    return true
  }

  dispatch(move: Move, atMs: number) {
    const active = this.#armed
    if (!active || active.baseline === move || active.dispatch || this.status?.state !== 'armed') return
    active.dispatch = {move, atMs}
    active.evidence.firstBuffered = active.evidence.events.length
    return active.evidence
  }

  cancel(owner: GuestSession, history: Probe & History) {
    const active = this.#armed
    if (!active || active.owner !== owner || active.test !== history.test || this.status?.state !== 'armed') return false
    append(active, history)
    this.stop()
    return true
  }

  stop(retired?: Move) {
    const active = this.#armed
    if (active && this.status?.state === 'armed' && (!retired || active.dispatch?.move === retired)) {
      active.evidence.state = retired ? 'superseded' : 'cancelled'
    }
  }

  challenge(owner: GuestSession, attempt: Attempt & History, move: Move, arrivalMs: number) {
    const active = this.#armed
    if (active?.owner === owner && active.test === attempt.test && active.evidence.state === 'cancelled') return null
    const sample = attempt.events.at(-1)
    if (!active || active.owner !== owner || active.test !== attempt.test || this.status?.state !== 'armed'
      || sample?.kind !== 'attempt' || attempt.offset + attempt.events.length <= active.evidence.events.length
      || (active.previous !== undefined && sample.atMs <= active.previous)
      || active.sequence >= attempt.sequence || !append(active, attempt)) return
    active.sequence = attempt.sequence
    const nonce = randomUUID()
    const dispatch = active.dispatch
    const destination = dispatch?.move === move && arrivalMs > dispatch.atMs
    const latest = active.evidence.events.at(-1)
    // Only the final attempt in a batch reached this listener. A host
    // receipt offset lets us locate buffered samples relative to dispatch
    // without comparing wall clocks or including setup in the measurement.
    if (destination && latest?.kind === 'attempt') latest.receivedMs = arrivalMs - dispatch.atMs
    active.challenge = {move, nonce, destination, expires: performance.now() + 3000}
    return nonce
  }

  acknowledge(owner: GuestSession, {test, sequence, nonce}: Receipt, move: Move, arrivalMs: number) {
    const active = this.#armed
    const challenge = active?.challenge
    if (!active || active.owner !== owner || active.test !== test || active.sequence !== sequence
      || this.status?.state !== 'armed' || !challenge || challenge.nonce !== nonce
      || challenge.move !== move || challenge.expires <= performance.now()) return
    delete active.challenge
    if (challenge.destination && active.dispatch) {
      active.evidence.state = 'verified'
      active.evidence.acknowledgedMs = arrivalMs - active.dispatch.atMs
      const {events, firstBuffered} = active.evidence
      const last = events.at(-1)
      if (!last || last.receivedMs === undefined) active.evidence.interruption = 'missing'
      else {
        // Locate dispatch on the phone's relative timeline using the challenge
        // receipt. Events already uploaded during setup cannot overlap T0.
        const start = last.atMs - last.receivedMs
        const timed = events.slice(firstBuffered).filter(event => event.atMs >= start)
        if (timed.some(event => event.kind === 'hidden' || event.kind === 'visible')) {
          active.evidence.interruption = 'suspended'
        } else if (timed.some(event => Math.min(event.intervalMs ?? 0, event.atMs - start) > 3500)) {
          active.evidence.interruption = 'gap'
        }
      }
    }
    return challenge.destination
  }
}
