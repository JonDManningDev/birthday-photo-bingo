import type { ProbeEvidence } from './probe.js'

type Answer = 'match' | 'mismatch' | 'missing' | 'unavailable'
type Check = {
  trigger: 'startup' | 'automatic' | 'manual' | 'dispatch'
  startedMs: number
  intervalMs: number | null
  host?: Answer
  authorities?: Answer[]
  superseded?: boolean
}

export type DnsUpdate = {
  kind: 'update' | 'restore'
  dispatchMs: number | null
  responseMs: number | null
  hostMs: number | null
  authoritativeMs: number | null
  probe?: ProbeEvidence
  reply?: 'accepted' | 'denied' | 'uncertain'
  outcome: 'pending' | 'applied' | 'unchanged' | 'conflict' | 'unknown'
}

export class Move {
  #start: number
  listener: 'off' | 'bind-failed' | 'ready' = 'off'
  certificate: 'valid' | 'invalid' | null = null
  listenerMs: number | null = null
  readonly retryIntervalMs = 5000
  readonly checks: Check[] = []
  readonly updates: DnsUpdate[] = []

  constructor(start: number, readonly order: number, readonly alias: string, readonly trigger: 'confirmation' | 'automatic',
    readonly testOnly: boolean) {
    this.#start = start
  }

  elapsed() {
    return performance.now() - this.#start
  }

  beginCheck(trigger: Check['trigger']) {
    const startedMs = this.elapsed()
    const prior = this.checks.at(-1)
    const check: Check = {trigger, startedMs, intervalMs: prior ? startedMs - prior.startedMs : null}
    this.checks.push(check)
    return check
  }
}
