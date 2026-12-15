import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ConnectionProbe } from './probe.js'
import type { Result } from './types.js'
import sharp from 'sharp'
import { photoLimits, verifyPhoto } from '../photo-uploads/verify-photo.js'

type Fingerprint = {bytes: number, sha256: string}
export type Confirmation = {prepared: Fingerprint, downloaded: Fingerprint}
type Photo = {id: string, folder: string, stored: Fingerprint, position?: number}
export type GuestSession = {
  scope: string
  number: number
  photos: Map<string, Photo>
  gallery: string[]
}

export function confirmPhoto(session: GuestSession, photo: Photo, {prepared, downloaded}: Confirmation) {
  const {bytes, sha256} = photo.stored
  if (![prepared, downloaded].every(value => value.bytes === bytes && value.sha256 === sha256)) return false
  photo.position ??= session.gallery.push(photo.id)
  return true
}

export function createPhotoService(directory: string) {
  const {maxBytes, maxEdge} = photoLimits({})
  let storage: Promise<string> | undefined
  let closing = false
  const writes = new Set<Promise<Buffer>>()
  const pending = new Map<string, Promise<boolean>>()

  function generateThumbnail({id, folder}: Photo, jpeg?: Buffer) {
    if (closing) return false
    const active = pending.get(id)
    if (active) return active
    const task = sharp(jpeg ?? join(folder, id + '.jpg'))
      .resize({width: 320, height: 320, fit: 'inside', withoutEnlargement: true})
      .jpeg({quality: 80}).toFile(join(folder, id + '-thumbnail.jpg'))
      .then(() => true, () => false)
      .finally(() => pending.delete(id))
    pending.set(id, task)
    return task
  }

  async function close() {
    closing = true
    await Promise.allSettled(writes)
    await Promise.allSettled(pending.values())
    if (storage) await rm(await storage, {recursive: true, force: true, maxRetries: 3})
  }

  async function store(session: GuestSession, body: Buffer, contentType: string | undefined) {
    const checked = await verifyPhoto(body, contentType, maxEdge)
    if ('error' in checked) return checked.error
    if (closing) return 'unavailable'
    const id = randomUUID()
    storage ??= mkdtemp(join(directory, 'photos-')).catch(error => {
      storage = undefined
      throw error
    })
    const write = storage.then(async folder => {
      const path = join(folder, id + '.jpg')
      await writeFile(path, body, {flag: 'wx'})
      return readFile(path)
    })
    writes.add(write)
    try {
      const jpeg = await write
      const folder = await storage
      if (closing) return 'unavailable'
      const stored = {bytes: jpeg.length, sha256: createHash('sha256').update(jpeg).digest('hex')}
      const photo = {id, stored, folder}
      session.photos.set(id, photo)
      void generateThumbnail(photo, jpeg)
      return {id, stored}
    } catch {
      return 'storage_failed'
    } finally {
      writes.delete(write)
    }
  }

  async function read({id, folder}: Photo, size: 'thumbnail' | 'gallery') {
    if (size === 'thumbnail') await pending.get(id)
    return readFile(join(folder, id + (size === 'thumbnail' ? '-thumbnail.jpg' : '.jpg')))
  }

  return {maxBytes, store, generateThumbnail, read, close}
}

export function createTrial(directory: string) {
  const runId = randomBytes(3).toString('hex').toUpperCase()
  const sessions = new Map<string, GuestSession>()
  const cookie = '__Host-bingo_trial='
  function sessionFor(header?: string) {
    const pair = header?.split(';').map(value => value.trim()).find(value => value.startsWith(cookie))
    return pair ? sessions.get(pair.slice(cookie.length)) : undefined
  }

  const photos = createPhotoService(directory)
  const results: Result[] = []
  return {runId, sessions, cookie, sessionFor, photos, results, probe: new ConnectionProbe()}
}
