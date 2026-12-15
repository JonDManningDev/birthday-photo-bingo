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
