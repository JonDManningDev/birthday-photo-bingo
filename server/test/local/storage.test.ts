import assert from 'node:assert/strict'
import { test } from 'node:test'
import { disposableProject } from '../../../scripts/disposable-project.mjs'
import { createObjectStorage } from '../../src/storage/object-storage.js'

test('the application key reads a private signed upload after repeat setup and restart', async (t) => {
  const { run, compose, env, settings: readSettings, cleanup } = disposableProject()
  t.after(cleanup)

  run('local:services')
  run('local:storage')
  const credentials = readSettings('storage.env')
  const info = JSON.parse(compose(['exec', '-T', 'garage', '/garage', 'json-api', 'GetKeyInfo', '-'], {
    input: JSON.stringify({ search: 'photo-app' }),
  }))
  assert.equal(info.permissions.createBucket, false)
  assert.equal(info.buckets.length, 1)
  assert.deepEqual(info.buckets[0].globalAliases, [credentials.S3_BUCKET])
  assert.deepEqual(info.buckets[0].permissions, { read: true, write: true, owner: false })
  const initial = readSettings('services.env')
  env.BINGO_S3_SIGNING_ENDPOINT = initial.S3_ENDPOINT!.replace('127.0.0.1', 'localhost')
  run('local:services')
  const settings = { ...readSettings('services.env'), ...credentials }
  const storage = createObjectStorage(settings)
  t.after(() => storage.close())
  const bytes = new Uint8Array([0, 137, 80, 78, 71, 13, 10, 26, 10, 255])
  const key = 'checks/upload.bin'
  const url = new URL(await storage.signUpload(key))
  assert.equal(url.origin, env.BINGO_S3_SIGNING_ENDPOINT)
  const upload = await fetch(url, { method: 'PUT', body: bytes })
  assert.equal(upload.status, 200)
  assert.deepEqual(await storage.readObject(key), bytes)
  url.search = ''
  assert.equal((await fetch(url)).status, 403)

  run('local:storage')
  assert.ok(readSettings('storage.env').S3_ACCESS_KEY_ID === credentials.S3_ACCESS_KEY_ID, 'setup changed the key ID')
  run('local:down')
  delete env.BINGO_S3_SIGNING_ENDPOINT
  run('local:services')
  run('local:storage')
  const afterRestart = readSettings('storage.env')
  assert.ok(afterRestart.S3_ACCESS_KEY_ID === credentials.S3_ACCESS_KEY_ID, 'restart changed the key ID')
  assert.ok(afterRestart.S3_SECRET_ACCESS_KEY === credentials.S3_SECRET_ACCESS_KEY, 'restart changed the secret')
  const reader = createObjectStorage({
    ...readSettings('services.env'), ...credentials, S3_SIGNING_ENDPOINT: 'http://127.0.0.1:1',
  })
  t.after(() => reader.close())
  assert.deepEqual(await reader.readObject(key), bytes)
})
