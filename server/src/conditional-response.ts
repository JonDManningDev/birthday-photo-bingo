import { createHash } from 'node:crypto'
import type { FastifyReply } from 'fastify'

export function conditionalResponse(reply: FastifyReply, result: {sessionId: string}) {
  reply.header('Vary', 'Cookie')
  return conditionalPublicResponse(reply, result)
}

export function conditionalPublicResponse(reply: FastifyReply, result: object) {
  const etag = '"' + createHash('sha256').update(JSON.stringify(result)).digest('base64url') + '"'
  reply.header('ETag', etag)
  const validators = reply.request.headers['if-none-match']?.split(',').map(value => value.trim().replace(/^W\//, ''))
  if (validators?.some(value => value === '*' || value === etag)) return reply.code(304).send()
  return result
}
