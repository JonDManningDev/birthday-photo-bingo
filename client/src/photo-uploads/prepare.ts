import {decodePhoto} from './heic'

const maxBytes = 2 * 1024 * 1024

export async function convertToJpeg(file: File) {
  const started = performance.now()
  let compressionAttempts = 0
  const image = await decodePhoto(file)
  const canvas = typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
  try {
    const context = canvas.getContext('2d')
    if (!context || !('drawImage' in context)) throw new Error('Canvas unavailable')
    const longEdge = Math.max(image.width, image.height)
    let limit = 2048
    while (true) {
      const scale = Math.min(1, limit / longEdge)
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of limit === 2048 ? [0.85, 0.8, 0.75] : [0.75]) {
        compressionAttempts++
        const jpeg = 'convertToBlob' in canvas
          ? await canvas.convertToBlob({type: 'image/jpeg', quality})
          : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (jpeg?.type !== 'image/jpeg') throw new Error('JPEG encoding failed')
        const gallery = await withoutMetadata(jpeg)
        if (gallery.size <= maxBytes) {
          return {jpeg: gallery, compressionAttempts, compressionMs: performance.now() - started}
        }
      }
      if (limit === 1) throw new Error('JPEG encoding failed')
      if (limit === 2048) limit = 1800
      else if (limit === 1800) limit = 1600
      else limit = Math.max(1, Math.floor(limit * 0.9))
    }
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}

// Canvas encoders can add metadata of their own, including ICC profiles.
// Keep the standard thumbnail-free JFIF header and the encoded pixels intact.
async function withoutMetadata(jpeg: Blob) {
  const bytes = new DataView(await jpeg.arrayBuffer())
  const parts: Blob[] = []
  let start = 0
  let offset = 2
  while (offset + 4 <= bytes.byteLength && bytes.getUint8(offset) === 0xff) {
    const marker = bytes.getUint8(offset + 1)
    if (marker === 0xda) break // First scan
    const length = bytes.getUint16(offset + 2)
    const end = offset + 2 + length
    if (length < 2 || end > bytes.byteLength) throw new Error('Invalid JPEG header')
    const jfif = offset === 2 && marker === 0xe0 && length === 16 &&
      bytes.getUint32(offset + 4) === 0x4a464946 && bytes.getUint8(offset + 8) === 0 && bytes.getUint16(end - 2) === 0
    if (!jfif && ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) {
      parts.push(jpeg.slice(start, offset))
      start = end
    }
    offset = end
  }
  return start ? new Blob([...parts, jpeg.slice(start)], {type: jpeg.type}) : jpeg
}
