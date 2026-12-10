import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseEnv } from 'node:util'

test('local shutdown and restart preserve a database row and a Garage bucket', (t) => {
  const project = 'birthday-photo-bingo-test-' + randomUUID()
  const directory = join('.local', project)
  const env = { ...process.env, BINGO_LOCAL_PROJECT: project, BINGO_POSTGRES_PORT: '0', BINGO_S3_PORT: '0' }
  const compose = (...args) => execFileSync('docker', ['compose', '-p', project, ...args], { env, encoding: 'utf8' })
  const run = (script) => execFileSync(process.execPath, [process.env.npm_execpath, 'run', script], { env, stdio: 'inherit' })

  t.after(() => {
    if (existsSync(directory)) {
      compose('down', '--volumes')
      rmSync(directory, { recursive: true })
    }
  })
  run('local:services')
  const settings = parseEnv(readFileSync(join(directory, 'services.env'), 'utf8'))
  assert.equal(new URL(settings.DATABASE_URL).username, 'bingo_app')
  assert.equal(new URL(settings.MIGRATION_DATABASE_URL).username, 'bingo_migrator')
  const sql = (statement) => compose('exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'birthday_photo_bingo', '-Atc', statement).trim()
  sql('CREATE TABLE service_probe AS SELECT 17 AS marker')
  compose('exec', '-T', 'garage', '/garage', 'bucket', 'create', 'service-probe')
  run('local:down')
  assert.equal(compose('ps', '--quiet').trim(), '')
  run('local:services')
  assert.equal(sql('SELECT marker FROM service_probe'), '17')
  compose('exec', '-T', 'garage', '/garage', 'bucket', 'info', 'service-probe')
})
