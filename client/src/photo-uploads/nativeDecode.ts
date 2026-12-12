// Inspect dimensions before allocating pixels. JPEG metadata can span
// many segments, so continue at the next marker with a bounded read.
async function dimensions(file: File) {
  if (file.size < 24) return
  const read = async (start: number) => new DataView(await file.slice(start, start + 256 * 1024).arrayBuffer())
  let start = 0
  let bytes = await read(start)
  if (bytes.getUint32(0) === 0x89504e47) {
    return {width: bytes.getUint32(16), height: bytes.getUint32(20), type: 'image/png'}
  }
  if (bytes.getUint16(0) !== 0xffd8) return
  let offset = 2
  while (start + offset + 9 <= file.size) {
    if (offset + 9 > bytes.byteLength) {
      start += offset
      bytes = await read(start)
      offset = 0
    }
    if (bytes.getUint8(offset) !== 0xff) break
    const marker = bytes.getUint8(offset + 1)
    if (marker === 0xff) {
      offset++
      continue
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const width = bytes.getUint16(offset + 7)
      const height = bytes.getUint16(offset + 5)
      if (!width || !height) break
      return {width, height, type: 'image/jpeg'}
    }
    const length = bytes.getUint16(offset + 2)
    if (length < 2 || marker === 0xda) break
    offset += length + 2
  }
  throw new Error('Missing JPEG dimensions')
}

export async function nativeDecode(file: File) {
  const size = await dimensions(file)
  const options: ImageBitmapOptions = {imageOrientation: 'from-image'}
  if (!size) return createImageBitmap(file, options)
  const {width, height, type} = size
  const pixels = width * height
  if (file.size < 32 * 1024 * 1024 && pixels < 64_000_000) return createImageBitmap(file, options)

  // WebCodecs can subsample a JPEG during decode. Request dimensions in
  // coded order so the frame's orientation is still applied exactly once.
  if (type === 'image/jpeg' && typeof ImageDecoder !== 'undefined' && await ImageDecoder.isTypeSupported(type)) {
    // JPEG decoders can round a request down to an eighth of the source.
    // Round up here, then use the canvas for the final fit without enlarging.
    const scale = Math.min(1, Math.ceil(8 * 2048 / Math.max(width, height)) / 8)
    const decoder = new ImageDecoder({
      type, data: file.stream(), desiredWidth: Math.max(1, Math.round(width * scale)),
      desiredHeight: Math.max(1, Math.round(height * scale)),
    })
    try {
      const {image} = await decoder.decode()
      try {
        return await createImageBitmap(image)
      } finally {
        image.close()
      }
    } finally {
      decoder.close()
    }
  }

  // Bitmap resizing is a hint. Some decoders allocate the entire source
  // before resizing. Avoid that path for extreme decoded sizes.
  if (pixels > 100_000_000) throw new Error('Unsafe decoded image size')
  const resizeWidth = Math.min(2048, width, height)
  return createImageBitmap(file, {...options, resizeWidth, resizeQuality: 'high'})
}
