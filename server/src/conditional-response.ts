import { createHash } from 'node:crypto'
import type { FastifyReply } from 'fastify'

export function conditionalResponse(reply: FastifyReply, result: {sessionId: string} | {teams: unknown[], canClaimHost: boolean, canCreateTeam: boolean}) {
  const etag = '"' + createHash('sha256').update(JSON.stringify(result)).digest('base64url') + '"'
  reply.header('ETag', etag)
  if ('sessionId' in result) reply.header('Vary', 'Cookie')
  const validators = reply.request.headers['if-none-match']?.split(',').map(value => value.trim().replace(/^W\//, ''))
  if (validators?.some(value => value === '*' || value === etag)) return reply.code(304).send()
  return result
}
