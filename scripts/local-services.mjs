import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const project = process.env.BINGO_LOCAL_PROJECT ?? 'birthday-photo-bingo'
const disposable = /^birthday-photo-bingo-test-[a-z0-9][a-z0-9-]*$/.test(project)
if (project !== 'birthday-photo-bingo' && !disposable) {
  throw new Error('Use birthday-photo-bingo or birthday-photo-bingo-test-<id> as BINGO_LOCAL_PROJECT.')
}
const directory = join('.local', project)
const env = { ...process.env }
if (disposable) {
  env.BINGO_POSTGRES_PORT ??= '0'
  env.BINGO_S3_PORT ??= '0'
}
const compose = (args, options = {}) => execFileSync('docker', ['compose', '-p', project, ...args], {
  env,
  encoding: 'utf8',
  ...options,
})

function prepareSecret(name, prefix = '') {
  const destination = join(directory, 'secrets', name)
  if (!existsSync(destination)) {
    const temporary = destination + '.' + randomUUID()
    writeFileSync(temporary, prefix + randomBytes(32).toString('hex'), { mode: 0o600 })
    try {
      linkSync(temporary, destination)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    } finally {
      unlinkSync(temporary)
    }
  }
}

function publishedPort(service, port) {
  const address = compose(['port', service, port]).trim()
  return new URL('tcp://' + address).port
}

function start() {
  mkdirSync(join(directory, 'secrets'), { recursive: true, mode: 0o700 })
  for (const name of ['postgres_password', 'migration_password', 'runtime_password']) {
    prepareSecret(name)
  }
  prepareSecret('garage.env', 'GARAGE_RPC_SECRET=')
  compose(['up', '-d', '--wait', '--wait-timeout', '120'], { stdio: 'inherit' })
  compose(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'birthday_photo_bingo'], {
    input: readFileSync('infra/local-database.sql'),
    stdio: ['pipe', 'ignore', 'inherit'],
  })
  const databasePort = publishedPort('postgres', '5432')
  const storagePort = publishedPort('garage', '3900')
  const migrationPassword = readFileSync(join(directory, 'secrets', 'migration_password'), 'utf8')
  const runtimePassword = readFileSync(join(directory, 'secrets', 'runtime_password'), 'utf8')
  const settings = [
    `MIGRATION_DATABASE_URL=postgresql://bingo_migrator:${migrationPassword}@127.0.0.1:${databasePort}/birthday_photo_bingo`,
    `DATABASE_URL=postgresql://bingo_app:${runtimePassword}@127.0.0.1:${databasePort}/birthday_photo_bingo`,
    `S3_ENDPOINT=http://127.0.0.1:${storagePort}`,
    `S3_SIGNING_ENDPOINT=http://127.0.0.1:${storagePort}`,
    'S3_REGION=garage',
  ]
  const temporary = join(directory, 'services.env.' + randomUUID())
  writeFileSync(temporary, settings.join('\n') + '\n', { mode: 0o600 })
  renameSync(temporary, join(directory, 'services.env'))
  console.log(`${project} ready. PostgreSQL on 127.0.0.1:${databasePort}, Garage on 127.0.0.1:${storagePort}.`)
}

switch (process.argv[2]) {
  case 'up':
    start()
    break
  case 'down':
    compose(['down'], { stdio: 'inherit' })
    break
  default:
    throw new Error('Expected the local services command up or down.')
}
