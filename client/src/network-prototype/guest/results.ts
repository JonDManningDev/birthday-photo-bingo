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
    stage: 'connection', device, browser, exchangeMs, retries,
    dns: timing(nav?.domainLookupStart, nav?.domainLookupEnd),
    connect: timing(nav?.connectStart, nav?.connectEnd),
  }
}

export async function report(result: object) {
  const response = await fetch('/api/results', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(result), signal: AbortSignal.timeout(10000),
  }).catch(() => null)
  return response?.ok
}
