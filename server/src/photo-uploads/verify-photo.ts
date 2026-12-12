export interface PhotoLimits {
  maxBytes: number
  maxEdge: number
}

export function photoLimits(env: Record<string, string | undefined>): PhotoLimits {
  function limit(name: string, ceiling: number) {
    const value = Number(env[name] ?? ceiling)
    if (!Number.isSafeInteger(value) || value < 1 || value > ceiling) throw new Error('Invalid ' + name)
    return value
  }
  return {maxBytes: limit('PHOTO_MAX_BYTES', 2 * 1024 * 1024), maxEdge: limit('PHOTO_MAX_EDGE', 2048)}
}

// Decoders can ignore comments, unknown APP segments and trailing data.
// Walk every scan and allow only the fixed JFIF header without a thumbnail.
function hasOnlyImageData(bytes: Buffer) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  let offset = 2
  let inScan = false
  while (offset < bytes.length) {
    if (inScan) offset = bytes.indexOf(0xff, offset)
    if (bytes[offset] !== 0xff) return false
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === undefined) return false
    // Byte stuffing and restart markers are part of the compressed scan.
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    if (marker === 0xd9) return offset === bytes.length
    if (offset + 2 > bytes.length) return false
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > bytes.length) return false
    if (marker === 0xe0) {
      if (offset !== 4 || length !== 16 || bytes.toString('latin1', 6, 11) !== 'JFIF\0' ||
        bytes[18] !== 0 || bytes[19] !== 0) return false
    } else {
      // Frame, Huffman table, scan, quantization table or restart interval.
      if (![0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(marker)) return false
    }
    inScan = marker === 0xda
    offset += length
  }
  return false
}

export async function verifyPhoto(bytes: Buffer, contentType: string | undefined, maxEdge: number) {
  const invalid = {error: 'invalid_image'} as const
  const oversized = {error: 'image_too_large'} as const
  if (contentType?.toLowerCase() !== 'image/jpeg' || !hasOnlyImageData(bytes)) return invalid
  const {default: sharp} = await import('sharp')
  try {
    const image = sharp(bytes, {failOn: 'warning', limitInputPixels: maxEdge * maxEdge})
    const metadata = await image.metadata()
    if (metadata.format !== 'jpeg') return invalid
    if (metadata.width > maxEdge || metadata.height > maxEdge) return oversized
    await image.raw().toBuffer()
    return {mediaType: 'image/jpeg'}
  } catch (error) {
    if (error instanceof Error && error.message.includes('pixel limit')) return oversized
    return invalid
  }
}
