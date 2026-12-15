type Answer = 'match' | 'mismatch' | 'missing' | 'unavailable'
type Check = {
  trigger: 'startup' | 'automatic' | 'manual' | 'save'
  startedMs: number
  host?: Answer
  authorities?: Answer[]
  superseded?: boolean
}

export class Move {
  #start: number
  listener: 'off' | 'bind-failed' | 'ready' = 'off'
  certificate: 'valid' | 'invalid' | null = null
  returningMs: number | null = null
  freshMs: number | null = null
  listenerMs: number | null = null
  manualSaveMs: number | null = null
  hostMs: number | null = null
  authoritativeMs: number | null = null
  readonly retryIntervalMs = 5000
  readonly checks: Check[] = []

  constructor(start: number, readonly order: number, readonly alias: string, readonly trigger: 'confirmation' | 'automatic',
    readonly testOnly: boolean) {
    this.#start = start
  }

  elapsed() {
    return performance.now() - this.#start
  }

  beginCheck(trigger: Check['trigger']) {
    const check: Check = {trigger, startedMs: this.elapsed()}
    this.checks.push(check)
    return check
  }
}
