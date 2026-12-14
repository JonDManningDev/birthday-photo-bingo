import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FastifyInstance, RawServerBase } from 'fastify'
import sharp from 'sharp'
import { photoLimits, verifyPhoto } from '../photo-uploads/verify-photo.js'

export type GuestSession = {number: number, remote: boolean, photos: Set<string>}

export function registerPhotos<T extends RawServerBase>(
  guest: FastifyInstance<T>, directory: string, origin: string,
  sessionFor: (header?: string) => GuestSession | undefined,
) {
  const {maxBytes, maxEdge} = photoLimits({})
  let storage: Promise<string> | undefined
  let closing = false
  const writes = new Set<Promise<Buffer>>()
  const pending = new Map<string, Promise<boolean>>()

  function generateThumbnail(folder: string, id: string) {
    const active = pending.get(id)
    if (active) return active
    const task = sharp(join(folder, id + '.jpg'))
      .resize({width: 320, height: 320, fit: 'inside', withoutEnlargement: true})
      .jpeg({quality: 80}).toFile(join(folder, id + '-thumbnail.jpg'))
      .then(() => true, () => false)
      .finally(() => pending.delete(id))
    pending.set(id, task)
    return task
  }

  guest.addHook('onClose', async () => {
    closing = true
    await Promise.allSettled(writes)
    await Promise.allSettled(pending.values())
    if (storage) await rm(await storage, {recursive: true, force: true, maxRetries: 3})
  })

  guest.addContentTypeParser('image/jpeg', {parseAs: 'buffer'}, (_, body, done) => done(null, body))
  guest.post<{Body: Buffer}>('/api/photos', {bodyLimit: maxBytes}, async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send()
    const session = sessionFor(request.headers.cookie)
    if (!session) return reply.code(401).send()
    const photo = await verifyPhoto(request.body, request.headers['content-type'], maxEdge)
    if ('error' in photo) return reply.code(400).send({error: photo.error})
    if (closing) return reply.code(503).send()
    const id = randomUUID()
    storage ??= mkdtemp(join(directory, 'photos-')).catch(error => {
      storage = undefined
      throw error
    })
    const write = storage.then(async folder => {
      const path = join(folder, id + '.jpg')
      await writeFile(path, request.body, {flag: 'wx'})
      return readFile(path)
    })
    writes.add(write)
    try {
      const jpeg = await write
      if (closing) return reply.code(503).send()
      session.photos.add(id)
      void generateThumbnail(await storage, id)
      const stored = {bytes: jpeg.length, sha256: createHash('sha256').update(jpeg).digest('hex')}
      return reply.code(201).send({id, stored})
    } catch {
      return reply.code(500).send({error: 'storage_failed'})
    } finally {
      writes.delete(write)
    }
  })

  guest.get('/api/gallery', async (request, reply) => {
    const session = sessionFor(request.headers.cookie)
    if (!session) return reply.code(401).send()
    return [...session.photos]
  })

  guest.route<{Params: {id: string}}>({
    method: ['GET', 'POST'], url: '/api/photos/:id/thumbnail',
    async handler(request, reply) {
      if (request.method === 'POST' && request.headers.origin !== origin) return reply.code(403).send()
      const session = sessionFor(request.headers.cookie)
      if (!session) return reply.code(401).send()
      const {id} = request.params
      if (!storage || !session.photos.has(id)) return reply.code(404).send()
      const folder = await storage
      if (request.method === 'POST') {
        if (closing) return reply.code(503).send()
        if (!await generateThumbnail(folder, id)) return reply.code(503).send({error: 'thumbnail_failed'})
        return reply.code(204).send()
      }
      await pending.get(id)
      try {
        return reply.type('image/jpeg').send(await readFile(join(folder, id + '-thumbnail.jpg')))
      } catch {
        return reply.code(503).send({error: 'thumbnail_failed'})
      }
    },
  })

  guest.get<{Params: {id: string}}>('/api/photos/:id', async (request, reply) => {
    const session = sessionFor(request.headers.cookie)
    if (!session) return reply.code(401).send()
    const {id} = request.params
    if (!storage || !session.photos.has(id)) return reply.code(404).send()
    try {
      return reply.type('image/jpeg').send(await readFile(join(await storage, id + '.jpg')))
    } catch {
      return reply.code(500).send({error: 'storage_failed'})
    }
  })
}
