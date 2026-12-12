// Playwright omits Blob bodies from request.postDataBuffer(). Read a copy
// at the browser network boundary and let the real signed PUT continue.
export async function captureGalleryTransfers(page) {
  const payloads = []
  await page.exposeFunction('recordPhoto', data => payloads.push(Buffer.from(data.split(',')[1], 'base64')))
  await page.addInitScript(() => {
    const send = globalThis.fetch
    globalThis.fetch = async (url, options) => {
      if (options?.method === 'PUT' && options.body instanceof Blob) {
        const reader = new globalThis.FileReader()
        const loaded = new Promise(resolve => { reader.onload = resolve })
        reader.readAsDataURL(options.body)
        await loaded
        await globalThis.recordPhoto(reader.result)
      }
      return send(url, options)
    }
  })
  return payloads
}
