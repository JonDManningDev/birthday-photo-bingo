import type { Measurements } from './Measurements'

type Report = ReturnType<typeof connectionResult> | ({retries: number} & (
  | {stage: 'preparationFailed' | 'galleryFailed' | 'galleryRecovered'}
  | {stage: 'uploadFailed', measurements: Measurements}
  | {stage: 'substituted' | 'downloadFailed' | 'changed' | 'verified', id: string, measurements: Measurements}
  | {stage: 'thumbnailFailed' | 'displayed', id: string}
))
export type RecordResult = (result: Report) => void

function timing(start?: number, end?: number) {
  if (start === undefined || end === undefined || end < start || !end) return 'unavailable'
  return start === end ? 'cached-or-reused' : end - start
}

export function connectionResult(exchangeMs: number, retries: number) {
  const ua = navigator.userAgent
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows|Macintosh|Linux/.test(ua) ? 'Desktop' : 'Other'
  const browser = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other'
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  return {
    stage: 'connection' as const, device, browser, exchangeMs, retries,
    dns: timing(nav?.domainLookupStart, nav?.domainLookupEnd),
    connect: timing(nav?.connectStart, nav?.connectEnd),
  }
}
