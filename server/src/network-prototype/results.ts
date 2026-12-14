import type { FastifyInstance, RawServerBase } from 'fastify'
import type { GuestSession } from './photos.js'

const duration = {type: 'number', minimum: 0, maximum: 86400000}
const timing = {anyOf: [duration, {enum: ['cached-or-reused', 'unavailable']}]}
const size = {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER}
const retries = {type: 'integer', minimum: 0, maximum: 1000}
const measurements = {
  type: 'object',
  additionalProperties: false,
  required: ['originalBytes', 'preparedBytes', 'compressionAttempts', 'compressionMs', 'uploadMs', 'integrity'],
  properties: {
    originalBytes: size, preparedBytes: size, compressionAttempts: size,
    compressionMs: duration, uploadMs: duration, retrievalMs: duration,
    bytesPerSecond: {type: 'number', minimum: 0},
    integrity: {enum: ['verified', 'unverified', 'mismatch']},
  },
}
const report = {
  type: 'object',
  additionalProperties: false,
  required: ['stage', 'retries'],
  oneOf: [
    {properties: {stage: {const: 'connection'}}, required: ['device', 'browser', 'dns', 'connect', 'exchangeMs']},
    {properties: {stage: {const: 'preparationFailed'}}},
    {properties: {stage: {const: 'uploadFailed'}}, required: ['measurements']},
    {properties: {stage: {enum: ['substituted', 'downloadFailed', 'changed', 'verified']}}, required: ['id', 'measurements']},
    {properties: {stage: {enum: ['thumbnailFailed', 'displayed']}}, required: ['id']},
  ],
  properties: {
    stage: {type: 'string'}, id: {type: 'string'}, measurements, retries,
    device: {enum: ['iPhone', 'iPad', 'Android', 'Desktop', 'Other']},
    browser: {enum: ['Safari', 'Chrome', 'Edge', 'Firefox', 'Other']},
    dns: timing, connect: timing, exchangeMs: duration,
  },
}

export function registerResults<T extends RawServerBase>(
  guest: FastifyInstance<T>, origin: string, address: string,
  sessionFor: (header?: string) => GuestSession | undefined,
) {
  const results: object[] = []
  guest.post<{Body: {stage: string, id?: string}}>('/api/results', {
    bodyLimit: 1024,
    schema: {body: report},
  }, async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send()
    const session = sessionFor(request.headers.cookie)
    if (!session) return reply.code(401).send()
    const network = address === '127.0.0.1' ? 'loopback' : session.remote ? 'lan' : 'host'
    const {id, ...record} = request.body
    const photo = id === undefined ? undefined : [...session.photos].indexOf(id) + 1
    if (photo === 0) return reply.code(404).send()
    results.push({...record, photo, number: session.number, network})
    return reply.code(204).send()
  })
  return results
}
