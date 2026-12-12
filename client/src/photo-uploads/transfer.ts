// Tabs share a membership. Transfers may overlap each other, but leaving must not overlap a transfer.
const key = (sessionId: string) => 'bingo.transfer.' + sessionId

export function duringTransfer<T>(sessionId: string, attemptId: string, signal: AbortSignal, upload: () => Promise<T>) {
  if (!navigator.locks) return upload()
  // A second tab can restore the attempt while the first is still sending it.
  // Check server status only after that transfer has released its lock.
  return navigator.locks.request(key(sessionId), {mode: 'shared', signal}, () =>
    navigator.locks.request('bingo.attempt.' + attemptId, {signal}, upload))
}

export function whenTransfersIdle<T>(sessionId: string, leave: () => Promise<T>) {
  if (!navigator.locks) return leave()
  return navigator.locks.request(key(sessionId), {mode: 'exclusive', ifAvailable: true}, lock => lock ? leave() : null)
}
