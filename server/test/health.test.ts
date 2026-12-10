import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.js'

test('GET /api/health reports that the API is running', async (t) => {
  const app = createApp()
  t.after(() => app.close())

  const response = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(response.statusCode, 200)
  assert.match(response.headers['content-type'] ?? '', /^application\/json(?:;|$)/i)
  assert.deepEqual(response.json(), { status: 'ok' })
})
