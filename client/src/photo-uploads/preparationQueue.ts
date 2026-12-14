import {convertToJpeg} from './prepare'

type Preparation = Awaited<ReturnType<typeof convertToJpeg>>

let worker: Worker | null | undefined
let queue = Promise.resolve()

// Conversion is exclusive across tabs where Web Locks are available.
// Transfers use a separate lock and can continue during the next conversion.
export function prepareGalleryPhoto(file: File, signal: AbortSignal) {
  const convert = () => {
    signal.throwIfAborted()
    return prepare(file)
  }
  if (navigator.locks) return navigator.locks.request('bingo.photo-preparation', {signal}, convert)
  const result = queue.then(convert)
  queue = result.then(() => {}, () => {})
  return result
}

async function prepare(file: File) {
  if (worker === undefined && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      worker = new Worker(new URL('./prepare.worker.ts', import.meta.url), {type: 'module'})
    } catch {
      worker = null
    }
  }
  const active = worker
  if (!active) return convertToJpeg(file)
  // Only one job can reach this point at a time. Keep the loaded worker
  // between photos, and release all handlers before the next job.
  try {
    return await new Promise<Preparation>((resolve, reject) => {
      active.onmessage = ({data}: MessageEvent<Preparation | string>) => {
        if (typeof data === 'string') reject(new DOMException('Photo preparation failed', data))
        else resolve(data)
      }
      active.onerror = () => {
        active.terminate()
        worker = null
        resolve(convertToJpeg(file))
      }
      active.postMessage(file)
    })
  } finally {
    active.onmessage = active.onerror = null
  }
}
