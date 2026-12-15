import type { GuestSession } from './service.js'

export type DnsTrigger = 'startup' | 'automatic' | 'manual' | 'dispatch' | 'restore'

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

type Timing = number | 'unavailable' | 'cached-or-reused'
type Measurements = {
  originalBytes: number, preparedBytes: number, compressionAttempts: number, compressionMs: number,
  uploadMs: number, bytesPerSecond?: number, retrievalMs?: number, integrity: 'verified' | 'unverified' | 'mismatch'
}
export type Report = {retries: number} & (
  | {stage: 'connection', device: string, browser: string, dns: Timing, connect: Timing, exchangeMs: number}
  | {stage: 'preparationFailed' | 'galleryFailed' | 'galleryRecovered'}
  | {stage: 'uploadFailed', measurements: Measurements}
  | {stage: 'substituted' | 'downloadFailed' | 'changed' | 'verified', id: string, measurements: Measurements}
  | {stage: 'thumbnailFailed' | 'displayed', id: string}
)
type Sanitize<T> = T extends unknown ? Omit<T, 'id'> : never
export type Result = Sanitize<Report> & {photo: number | undefined, number: number, network: string, move: number}

export type Configuration = {settings: 'configured', guestUrl: string, port: number}
export type Settings = Configuration | {settings: 'missing' | 'invalid'}
export type Listener = {
  status: Configuration & {
    address: string, adapter: string
    certificate: 'valid' | 'invalid'
    listener: 'ready' | 'off' | 'bind-failed'
  }
} & ({
  guest: {close: () => Promise<void>, listening: () => boolean}
  remote: Set<GuestSession>
  expires: number
} | {guest?: never, remote?: never, expires?: never})
