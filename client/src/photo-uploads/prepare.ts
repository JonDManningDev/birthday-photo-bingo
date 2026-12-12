const maxBytes = 2 * 1024 * 1024

export async function prepareGalleryPhoto(file: File) {
  const image = await createImageBitmap(file, {imageOrientation: 'from-image'})
  const canvas = document.createElement('canvas')
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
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
        const jpeg = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(blob => blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('JPEG encoding failed')),
            'image/jpeg', quality)
        })
        if (jpeg.size <= maxBytes) return jpeg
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
