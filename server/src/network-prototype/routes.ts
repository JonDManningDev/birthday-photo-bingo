import type { FastifyInstance, RawServerBase } from 'fastify'
import { confirmation, report } from './json-schema.js'
import { confirmPhoto, type createPhotoService, type Confirmation, type GuestSession } from './service.js'
import type { Report, Result } from './types.js'

export class GuestAccessError extends Error {
  constructor(readonly code: 'session_required' | 'not_found') {
    super(code)
  }
}

type PhotoRequest = {Params: {id: string}}

export function registerGuestRoutes<T extends RawServerBase>(
  guest: FastifyInstance<T>,
  {sessionFor, photos, results}: {
    sessionFor: (header?: string) => GuestSession | undefined
    photos: ReturnType<typeof createPhotoService>
    results: Result[]
  },
  address: string, remote: Set<GuestSession>, listenerId: string, move: number,
) {
  function requireSession(request: {headers: {cookie?: string | undefined}}) {
    const session = sessionFor(request.headers.cookie)
    if (!session) throw new GuestAccessError('session_required')
    return session
  }

  function ownedPhoto(session: GuestSession, id: string) {
    const photo = session.photos.get(id)
    if (!photo) throw new GuestAccessError('not_found')
    return photo
  }

  guest.addContentTypeParser('image/jpeg', {parseAs: 'buffer'}, (_, body, done) => done(null, body))
  guest.post<{Body: Buffer}>('/api/photos', {bodyLimit: photos.maxBytes}, async (request, reply) => {
    const session = requireSession(request)
    const result = await photos.store(session, request.body, request.headers['content-type'])
    if (typeof result !== 'string') return reply.code(201).send(result)
    const status = result === 'storage_failed' ? 500 : result === 'unavailable' ? 503 : 400
    return reply.code(status).send({code: result, requestId: request.id})
  })

  guest.get('/api/gallery', async request => requireSession(request).gallery)

  guest.post<PhotoRequest & {Body: Confirmation}>('/api/photos/:id/verify', {
    bodyLimit: 512, schema: {body: confirmation},
  }, async (request, reply) => {
    const session = requireSession(request)
    const photo = ownedPhoto(session, request.params.id)
    if (!confirmPhoto(session, photo, request.body)) {
      return reply.code(409).send({code: 'integrity_mismatch', requestId: request.id})
    }
    return reply.code(204).send()
  })

  for (const size of ['gallery', 'thumbnail'] as const) {
    const url = size === 'thumbnail' ? '/api/photos/:id/thumbnail' : '/api/photos/:id'
    guest.get<PhotoRequest>(url, async (request, reply) => {
      const session = requireSession(request)
      const photo = ownedPhoto(session, request.params.id)
      try {
        return reply.type('image/jpeg').send(await photos.read(photo, size))
      } catch {
        if (size === 'thumbnail') return reply.code(503).send({code: 'thumbnail_failed', requestId: request.id})
        return reply.code(500).send({code: 'storage_failed', requestId: request.id})
      }
    })
  }

  guest.post<PhotoRequest>('/api/photos/:id/thumbnail', async (request, reply) => {
    const session = requireSession(request)
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    const photo = ownedPhoto(session, request.params.id)
    if (!await photos.generateThumbnail(photo)) return reply.code(503).send({code: 'thumbnail_failed', requestId: request.id})
    return reply.code(204).send()
  })

  guest.post<{Body: Report & {id?: string}}>('/api/results', {
    bodyLimit: 1024,
    schema: {body: report},
  }, async (request, reply) => {
    const session = requireSession(request)
    const network = address.startsWith('127.') ? 'loopback' : remote.has(session) ? 'lan' : 'host'
    const {id, ...record} = request.body
    if (record.stage === 'connection' && request.headers['x-trial-listener'] !== listenerId) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    const photo = id === undefined ? undefined : ownedPhoto(session, id)
    if (record.stage === 'verified' && (!photo?.position || record.measurements.preparedBytes !== photo.stored.bytes)) {
      return reply.code(409).send({code: 'integrity_mismatch', requestId: request.id})
    }
    results.push({...record, photo: photo?.position, number: session.number, network, move})
    return reply.code(204).send()
  })
}
