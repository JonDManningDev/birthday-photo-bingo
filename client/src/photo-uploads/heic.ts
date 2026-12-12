import decoderUrl from 'libheif-js/libheif-wasm/libheif-bundle.mjs?url'
import type {MainModule} from 'libheif-js/libheif-wasm/libheif'
import {nativeDecode} from './nativeDecode'

let decoder: Promise<MainModule> | undefined
let failures = 0

async function loadDecoder(): Promise<MainModule> {
  // A failed import can stay in the browser's module map. A fragment
  // gives the retry a fresh module identity with the same HTTP cache key.
  const url = failures ? decoderUrl + '#retry-' + failures : decoderUrl
  try {
    const {default: initialize} = await import(/* @vite-ignore */ url)
    return await initialize()
  } catch {
    decoder = undefined
    failures++
    throw new DOMException('Could not load HEIC support', 'HeicDownloadError')
  }
}

export async function decodePhoto(file: File) {
  try {
    return await nativeDecode(file)
  } catch (error) {
    if (!/^image\/hei[cf](-sequence)?$/i.test(file.type) && !/\.hei[cf]$/i.test(file.name)) throw error
  }
  const heif = await (decoder ??= loadDecoder())
  const context = heif.heif_context_alloc()
  try {
    const result = heif.heif_context_read_from_memory(context, new Uint8Array(await file.arrayBuffer()))
    if (result.code !== heif.heif_error_code.heif_error_Ok) throw new Error('Invalid HEIF')
    const handle = heif.heif_js_context_get_primary_image_handle(context)
    if (!handle || handle.code) throw new Error('Missing HEIF primary image')
    try {
      const width = heif.heif_image_handle_get_width(handle)
      const height = heif.heif_image_handle_get_height(handle)
      if (width < 1 || height < 1 || width * height > 50_000_000) throw new Error('Unsafe HEIF dimensions')
      const decoded = await heif.heif_js_decode_image2(handle, heif.heif_colorspace.heif_colorspace_RGB,
        heif.heif_chroma.heif_chroma_interleaved_RGBA)
      if (!decoded || decoded.code) throw new Error('HEIF decoding failed')
      try {
        // libheif already applied rotation. Read its RGBA plane in place,
        // excluding any row padding, before we release the WASM allocation.
        const {data, stride} = decoded.channels[0]
        const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
        return await createImageBitmap(new ImageData(pixels, stride / 4, height), 0, 0, width, height)
      } finally {
        heif.heif_image_release(decoded.image)
      }
    } finally {
      heif.heif_image_handle_release(handle)
    }
  } finally {
    heif.heif_context_free(context)
  }
}
