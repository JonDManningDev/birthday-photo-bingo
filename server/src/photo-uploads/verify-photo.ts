export interface PhotoLimits {
  maxBytes: number
  maxPixels: number
}

export function photoLimits(env: Record<string, string | undefined>): PhotoLimits {
  function positive(name: string, fallback: number) {
    const value = Number(env[name] ?? fallback)
    if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) throw new Error('Invalid ' + name)
    return value
  }
  return {maxBytes: positive('PHOTO_MAX_BYTES', 32 * 1024 * 1024), maxPixels: positive('PHOTO_MAX_PIXELS', 64_000_000)}
}

function completePng(bytes: Buffer) {
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset)
    const chunk = bytes.toString('ascii', offset + 4, offset + 8)
    offset += length + 12
    if (chunk === 'IEND') {
      return length === 0 && offset === bytes.length && bytes.readUInt32BE(offset - 4) === 0xae426082
    }
  }
  return false
}

export async function verifyPhoto(source: Uint8Array, maxPixels: number) {
  const {default: sharp} = await import('sharp')
  const bytes = Buffer.from(source.buffer, source.byteOffset, source.byteLength)
  const invalid = {error: 'invalid_image'} as const
  const oversized = {error: 'image_too_large'} as const
  try {
    const image = sharp(bytes, {failOn: 'warning', limitInputPixels: maxPixels})
    const metadata = await image.metadata()
    if (metadata.width * metadata.height > maxPixels) return oversized
    let mediaType: string
    if (metadata.format === 'png' && completePng(bytes)) mediaType = 'image/png'
    else if (metadata.format === 'jpeg') mediaType = 'image/jpeg'
    else if (metadata.format === 'heif' && metadata.compression === 'hevc') mediaType = 'image/heic'
    else return invalid
    await image.stats()
    return {mediaType}
  } catch (error) {
    if (error instanceof Error && error.message.includes('pixel limit')) return oversized
    return invalid
  }
}
