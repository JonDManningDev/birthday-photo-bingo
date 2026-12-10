import assert from 'node:assert/strict'
import { test } from 'node:test'
import { disposableProject } from './disposable-project.mts'

test('local shutdown and restart preserve a database row and a Garage bucket', (t) => {
  const { run, compose, settings, cleanup } = disposableProject()
  t.after(cleanup)
  run('local:services')
  const services = settings('services.env')
  assert.equal(new URL(services.DATABASE_URL).username, 'bingo_app')
  assert.equal(new URL(services.MIGRATION_DATABASE_URL).username, 'bingo_migrator')
  const sql = (statement) => compose(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'birthday_photo_bingo', '-Atc', statement]).trim()
  sql('CREATE TABLE service_probe AS SELECT 17 AS marker')
  compose(['exec', '-T', 'garage', '/garage', 'bucket', 'create', 'service-probe'])
  run('local:down')
  assert.equal(compose(['ps', '--quiet']).trim(), '')
  run('local:services')
  assert.equal(sql('SELECT marker FROM service_probe'), '17')
  compose(['exec', '-T', 'garage', '/garage', 'bucket', 'info', 'service-probe'])
})
