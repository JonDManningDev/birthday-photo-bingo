import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { localComposeProject } from './local-compose.mts'

const { project, disposable, directory, env, compose } = localComposeProject(process.env)

function prepareSecret(destination, contents) {
  if (!existsSync(destination)) {
    const temporary = destination + '.' + randomUUID()
    writeFileSync(temporary, contents, { mode: 0o600 })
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
  for (const name of ['postgres_password', 'migration_password', 'runtime_password', 'worker_password']) {
    prepareSecret(join(directory, 'secrets', name), randomBytes(32).toString('hex'))
  }
  const pin = () => String(randomInt(10000)).padStart(4, '0')
  prepareSecret(join(directory, 'team-pins.env'), `BIRTHDAY_CREW_PIN=${pin()}\nPARTY_GUESTS_PIN=${pin()}\n`)
  prepareSecret(join(directory, 'secrets', 'garage.env'), 'GARAGE_RPC_SECRET=' + randomBytes(32).toString('hex'))
  compose(['up', '-d', '--wait', '--wait-timeout', '120'], { stdio: 'inherit' })
  compose(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'birthday_photo_bingo'], {
    input: readFileSync('infra/local-database.sql'),
    stdio: ['pipe', 'ignore', 'inherit'],
  })
  const databasePort = publishedPort('postgres', '5432')
  const storagePort = publishedPort('garage', '3900')
  const migrationPassword = readFileSync(join(directory, 'secrets', 'migration_password'), 'utf8')
  const runtimePassword = readFileSync(join(directory, 'secrets', 'runtime_password'), 'utf8')
  const workerPassword = readFileSync(join(directory, 'secrets', 'worker_password'), 'utf8')
  const localEndpoint = `http://127.0.0.1:${storagePort}`
  const settings = [
    `MIGRATION_DATABASE_URL=postgresql://bingo_migrator:${migrationPassword}@127.0.0.1:${databasePort}/birthday_photo_bingo`,
    `WORKER_DATABASE_URL=postgresql://bingo_worker:${workerPassword}@127.0.0.1:${databasePort}/birthday_photo_bingo`,
    `DATABASE_URL=postgresql://bingo_app:${runtimePassword}@127.0.0.1:${databasePort}/birthday_photo_bingo`,
    `S3_ENDPOINT=${env.BINGO_S3_ENDPOINT ?? localEndpoint}`,
    `S3_SIGNING_ENDPOINT=${env.BINGO_S3_SIGNING_ENDPOINT ?? localEndpoint}`,
    'S3_REGION=garage',
  ]
  const temporary = join(directory, 'services.env.' + randomUUID())
  writeFileSync(temporary, settings.join('\n') + '\n', { mode: 0o600 })
  renameSync(temporary, join(directory, 'services.env'))
  console.log(`${project} ready. PostgreSQL on 127.0.0.1:${databasePort}, Garage on 127.0.0.1:${storagePort}.`)
}

function garage(operation, payload = null) {
  // Keep credentials out of process arguments, terminal output and thrown child-process errors.
  let output
  try {
    output = compose(['exec', '-T', 'garage', '/garage', 'json-api', operation, '-'], {
      input: JSON.stringify(payload),
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  } catch {
    throw new Error(`Garage ${operation} failed for ${project}. Check that local:services is ready.`)
  }
  return JSON.parse(output)
}

function provisionStorage() {
  const name = disposable ? 'birthday-photos-test' : 'birthday-photos'
  const file = join(directory, 'storage.env')
  prepareSecret(file, [
    `S3_BUCKET=${name}`,
    `S3_ACCESS_KEY_ID=GK${randomBytes(12).toString('hex')}`,
    `S3_SECRET_ACCESS_KEY=${randomBytes(32).toString('hex')}`,
    '',
  ].join('\n'))
  const settings = parseEnv(readFileSync(file, 'utf8'))
  const buckets = garage('ListBuckets')
  const bucket = buckets.find((bucket) => bucket.globalAliases.includes(name))
    ?? garage('CreateBucket', { globalAlias: name })
  const accessKeyId = settings.S3_ACCESS_KEY_ID
  if (!garage('ListKeys').some((key) => key.id === accessKeyId)) {
    garage('ImportKey', { name: 'photo-app', accessKeyId, secretAccessKey: settings.S3_SECRET_ACCESS_KEY })
  }
  garage('AllowBucketKey', { bucketId: bucket.id, accessKeyId, permissions: { read: true, write: true } })
  console.log(`Private bucket ${name} ready for ${project}.`)
}

switch (process.argv[2]) {
  case 'up':
    start()
    break
  case 'phone-cors':
    await (await import('./phone-cors.mjs')).configurePhoneCors(garage)
    break
  case 'storage':
    provisionStorage()
    break
  case 'destroy-volumes':
    console.log('Removing PostgreSQL records and Garage objects for ' + project + '.')
    compose(['--profile', 'media', 'down', '--volumes'], { stdio: 'inherit' })
    break
  case 'down':
    compose(['--profile', 'media', 'down'], { stdio: 'inherit' })
    break
  default:
    throw new Error('Expected up, storage, phone-cors, down or destroy-volumes.')
}
