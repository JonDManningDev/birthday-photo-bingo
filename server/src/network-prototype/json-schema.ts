const duration = {type: 'number', minimum: 0, maximum: 86400000}
const timing = {anyOf: [duration, {enum: ['cached-or-reused', 'unavailable']}]}
const size = {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER}
const id = {type: 'string', format: 'uuid'}
const retry = {type: 'integer', minimum: 0, maximum: 1}
export const noQuery = {type: 'object', additionalProperties: false}
export const networkConfirmation = {
  querystring: noQuery,
  body: {type: 'object', additionalProperties: false, properties: {id: {type: 'string', minLength: 1}}},
}

function fields(properties: Record<string, unknown>) {
  return {type: 'object', additionalProperties: false, required: Object.keys(properties), properties}
}

const probe = {test: id, runId: {type: 'string', pattern: '^[A-F0-9]{6}$'}}
const attempt = {...probe, sequence: {type: 'integer', minimum: 1, maximum: 1800}}
export const probeArm = fields(probe)
const history = {
  offset: {type: 'integer', minimum: 0, maximum: 5000},
  events: {type: 'array', maxItems: 5000, items: fields({
    kind: {enum: ['attempt', 'failed', 'timeout', 'hidden', 'visible']}, atMs: duration,
  })},
}
export const probeCancel = fields({...probe, ...history})
export const probeChallenge = fields({...attempt, ...history})
export const probeReceipt = fields({...attempt, nonce: id})

const fingerprint = fields({bytes: size, sha256: {type: 'string', pattern: '^[a-f0-9]{64}$'}})
export const confirmation = fields({prepared: fingerprint, downloaded: fingerprint})

function measurements(integrity: string, retrieval: boolean, uploaded = true) {
  const schema = fields({
    originalBytes: size, preparedBytes: size, compressionAttempts: size,
    compressionMs: duration, uploadMs: duration, integrity: {const: integrity},
    ...(retrieval ? {retrievalMs: duration} : {}),
  })
  if (uploaded) schema.properties.bytesPerSecond = {type: 'number', minimum: 0}
  return schema
}

export const report = {
  oneOf: [
    fields({
      stage: {const: 'connection'}, retries: {type: 'integer', minimum: 0, maximum: 1000},
      device: {enum: ['iPhone', 'iPad', 'Android', 'Desktop', 'Other']},
      browser: {enum: ['Safari', 'Chrome', 'Edge', 'Firefox', 'Other']},
      dns: timing, connect: timing, exchangeMs: duration,
    }),
    fields({stage: {enum: ['preparationFailed', 'galleryFailed']}, retries: retry}),
    fields({stage: {const: 'galleryRecovered'}, retries: {const: 1}}),
    fields({stage: {const: 'uploadFailed'}, retries: retry, measurements: measurements('unverified', false, false)}),
    fields({stage: {const: 'substituted'}, retries: retry, id, measurements: measurements('mismatch', false)}),
    fields({stage: {const: 'downloadFailed'}, retries: retry, id, measurements: measurements('unverified', true)}),
    fields({stage: {const: 'changed'}, retries: retry, id, measurements: measurements('mismatch', true)}),
    fields({stage: {const: 'verified'}, retries: retry, id, measurements: measurements('verified', true)}),
    fields({stage: {enum: ['thumbnailFailed', 'displayed']}, retries: retry, id}),
  ],
}
