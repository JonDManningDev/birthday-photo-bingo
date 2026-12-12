// Tabs share a membership. Transfers may overlap each other, but leaving must not overlap a transfer.
const key = (sessionId: string) => 'bingo.transfer.' + sessionId

export function duringTransfer<T>(sessionId: string, signal: AbortSignal, upload: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request(key(sessionId), {mode: 'shared', signal}, upload) : upload()
}

export function whenTransfersIdle<T>(sessionId: string, leave: () => Promise<T>) {
  if (!navigator.locks) return leave()
  return navigator.locks.request(key(sessionId), {mode: 'exclusive', ifAvailable: true}, lock => lock ? leave() : null)
}
