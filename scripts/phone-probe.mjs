import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('phone-check.html', import.meta.url))
const bytes = Buffer.from('Birthday Photo Bingo Wi-Fi check\n')
const idPattern = /^\/verify\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/

export function phoneProbe(appOrigin, settings, storage) {
  // Each run and each tap gets a new object. An earlier success cannot satisfy the next check.
  const prefix = 'checks/phone/' + randomUUID() + '/'
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(page)
      }
      if (req.method !== 'POST' || req.headers.origin !== appOrigin) return reply(403, {})
      if (req.url === '/begin') {
        const id = randomUUID()
        return reply(200, { id, url: await storage.signUpload(prefix + id) })
      }
      const match = idPattern.exec(req.url)
      if (!match) return reply(404, {})
      const key = prefix + match[1]
      const saved = await storage.readObject(key)
      const matched = bytes.equals(saved)
      const unsigned = await fetch(settings.S3_ENDPOINT + '/' + settings.S3_BUCKET + '/' + key)
      await unsigned.body?.cancel()
      return reply(matched && unsigned.status === 403 ? 200 : 422, {
        bytes: saved.length, matched, unsignedStatus: unsigned.status,
      })
    } catch {
      return reply(502, { error: 'storage_check_failed' })
    }
  }
}
