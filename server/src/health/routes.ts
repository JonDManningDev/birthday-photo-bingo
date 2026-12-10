import type { FastifyInstance } from 'fastify'
import { healthResponseSchema } from './json-schema.js'

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get('/api/health', {
    schema: { response: { 200: healthResponseSchema } },
  }, async () => ({ status: 'ok' }))
}
