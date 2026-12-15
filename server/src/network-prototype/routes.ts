import type { FastifyInstance, RawServerBase } from 'fastify'
import type { createDashboardService } from './dashboard/service.js'
import { confirmation, networkConfirmation, noQuery, probeArm, probeCancel, probeChallenge, probeReceipt, report } from './json-schema.js'
import type { Move } from './move.js'
import { confirmPhoto, type createPhotoService, type createTrial, type Confirmation, type GuestSession } from './service.js'
import type { Attempt, History, Probe, Receipt, Report, Result } from './types.js'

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

  guest.post('/api/acknowledge', {schema: {querystring: noQuery}},
    async (request, reply) => {
      const session = requireSession(request)
      if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
      if (request.headers['x-trial-listener'] !== listenerId || request.headers['x-trial-scope'] !== session.scope) {
        return reply.code(409).send({code: 'unavailable', requestId: request.id})
      }
      return reply.code(204).send()
    })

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
    const photo = id === undefined ? undefined : ownedPhoto(session, id)
    if (request.headers['x-trial-listener'] !== listenerId) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    if (record.stage === 'verified' && (!photo?.position || record.measurements.preparedBytes !== photo.stored.bytes)) {
      return reply.code(409).send({code: 'integrity_mismatch', requestId: request.id})
    }
    results.push({...record, photo: photo?.position, number: session.number, network, move})
    return reply.code(204).send()
  })
}

export function registerProbeRoutes<T extends RawServerBase>(
  guest: FastifyInstance<T>, trial: ReturnType<typeof createTrial>, move: Move, listener: string,
  remote: Set<GuestSession>, isRemote: (peer: string) => boolean,
) {
  const {probe, runId} = trial
  guest.register(async app => {
    // Stamp the request before asynchronous network admission.
    const arrivals = new WeakMap<object, number>()
    app.addHook('onRequest', async request => { arrivals.set(request, move.elapsed()) })
    app.addHook('preHandler', async (request, reply) => {
      const owner = trial.sessionFor(request.headers.cookie)
      if (!owner || request.headers['x-trial-scope'] !== owner.scope || (request.body as Probe).runId !== runId) {
        return reply.code(401).send({code: 'session_required', requestId: request.id})
      }
      if (!isRemote(request.ip)) return reply.code(403).send({code: 'remote_required', requestId: request.id})
    })
    app.post<{Body: Probe}>('/arm', {schema: {body: probeArm, querystring: noQuery}}, async (request, reply) => {
      const owner = trial.sessionFor(request.headers.cookie)!
      if (request.headers['x-trial-listener'] !== listener || !remote.has(owner)
        || !probe.arm(owner, request.body.test, move)) {
        return reply.code(409).send({code: 'unavailable', requestId: request.id})
      }
      return reply.code(204).send()
    })

    app.post<{Body: Probe & History}>('/cancel', {schema: {body: probeCancel, querystring: noQuery}}, async (request, reply) => {
      if (!probe.cancel(trial.sessionFor(request.headers.cookie)!, request.body)) {
        return reply.code(409).send({code: 'unavailable', requestId: request.id})
      }
      return reply.code(204).send()
    })

    app.post<{Body: Attempt & History}>('/challenge', {
      schema: {body: probeChallenge, querystring: noQuery},
    }, async (request, reply) => {
      const marker = request.headers['x-probe-marker']
      const challenge = probe.challenge(trial.sessionFor(request.headers.cookie)!, request.body, move, arrivals.get(request)!,
        typeof marker === 'string' ? marker : undefined)
      if (challenge === null) return reply.code(410).send({code: 'cancelled', requestId: request.id})
      if (!challenge) return reply.code(409).send({code: 'unavailable', requestId: request.id})
      return {runId, test: request.body.test, sequence: request.body.sequence, nonce: challenge.nonce, marker: challenge.marker, listener}
    })
    app.post<{Body: Receipt}>('/acknowledge', {schema: {body: probeReceipt, querystring: noQuery}}, async (request, reply) => {
      const owner = trial.sessionFor(request.headers.cookie)!
      const destination = probe.acknowledge(owner, request.body, move, arrivals.get(request)!)
      if (destination === undefined) return reply.code(409).send({code: 'unavailable', requestId: request.id})
      remote.add(owner)
      const {test, sequence, nonce} = request.body
      return {runId, test, sequence, nonce, listener, destination}
    })
  }, {prefix: '/api/probe'})
}

export function registerDashboardRoutes(dashboard: FastifyInstance, service: Awaited<ReturnType<typeof createDashboardService>>) {
  dashboard.get('/api/status', () => service.readStatus())
  dashboard.post('/api/cloudflare/check', {schema: {querystring: noQuery}}, async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    const result = await service.checkAccess()
    if (!('review' in result)) return result
    const {review, ...access} = result
    reply.header('x-dns-review', review)
    return access
  })
  for (const kind of ['update', 'restore'] as const) {
    dashboard.post('/api/cloudflare/' + kind, {schema: {querystring: noQuery}}, async (request, reply) => {
      if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
      const result = await service.updateDns(request.headers['x-dns-review']?.toString(),
        request.headers['x-network-selection']?.toString(), kind)
      return result ?? reply.code(409).send({code: 'unavailable', requestId: request.id})
    })
  }
  dashboard.post<{Body: {id?: string}}>('/api/network/confirm', {schema: networkConfirmation}, async (request, reply) => {
    const status = await service.confirm(request.body.id, request.headers['x-network-selection']?.toString())
    return status ?? reply.code(409).send({code: 'unavailable', requestId: request.id})
  })

  dashboard.post('/api/cancel-probe', {schema: {querystring: noQuery}}, async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!service.cancelProbe(request.headers['x-trial-probe']?.toString())) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    return reply.code(204).send()
  })
  dashboard.post('/api/recheck', {schema: {querystring: noQuery}}, async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    if (!await service.recheck(request.headers['x-network-selection']?.toString())) {
      return reply.code(409).send({code: 'unavailable', requestId: request.id})
    }
    return reply.code(204).send()
  })
  dashboard.post('/api/stop', {schema: {querystring: noQuery}}, async (request, reply) => {
    if (request.body !== undefined) return reply.code(400).send({code: 'invalid_request', requestId: request.id})
    await service.closeGuest()
    reply.raw.once('finish', () => dashboard.close())
    return reply.code(204).send()
  })
}
