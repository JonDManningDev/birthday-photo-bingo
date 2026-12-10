import Fastify from 'fastify'
import { registerHealthRoutes } from './health/routes.js'

export function createApp() {
  const app = Fastify()
  app.register(registerHealthRoutes)
  return app
}
