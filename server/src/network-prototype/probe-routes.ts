import type { FastifyInstance, RawServerBase } from 'fastify'
import { noQuery, probeArm, probeCancel, probeChallenge, probeReceipt } from './json-schema.js'
import type { Move } from './move.js'
import type { Attempt, History, Probe, Receipt } from './probe.js'
import type { createTrial, GuestSession } from './service.js'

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
      const nonce = probe.challenge(trial.sessionFor(request.headers.cookie)!, request.body, move, arrivals.get(request)!)
      if (nonce === null) return reply.code(410).send({code: 'cancelled', requestId: request.id})
      if (!nonce) return reply.code(409).send({code: 'unavailable', requestId: request.id})
      return {runId, test: request.body.test, sequence: request.body.sequence, nonce, listener}
    })
    app.post<{Body: Receipt}>('/acknowledge', {schema: {body: probeReceipt, querystring: noQuery}}, async (request, reply) => {
      const owner = trial.sessionFor(request.headers.cookie)!
      const destination = probe.acknowledge(owner, request.body, move, arrivals.get(request)!)
      if (destination === undefined) return reply.code(409).send({code: 'unavailable', requestId: request.id})
      remote.add(owner)
      return {...request.body, listener, destination}
    })
  }, {prefix: '/api/probe'})
}
