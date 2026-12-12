import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { localComposeProject } from './local-compose.mts'

export function startMedia(env, signingEndpoint, port) {
  const { directory, compose } = localComposeProject({...env, BINGO_MEDIA_PORT: port})
  const settings = parseEnv(readFileSync(join(directory, 'services.env'), 'utf8'))
  function databaseUrl(connectionString) {
    const url = new URL(connectionString)
    url.hostname = 'postgres'
    url.port = '5432'
    return url.href
  }
  const s3 = 'S3_ENDPOINT=http://garage:3900\nS3_REGION=garage\n'
  const signing = 'S3_SIGNING_ENDPOINT=' + (signingEndpoint ?? settings.S3_SIGNING_ENDPOINT) + '\n'
  const limits = ['PHOTO_MAX_BYTES', 'PHOTO_MAX_PIXELS'].filter(name => env[name] !== undefined)
    .map(name => {
      if (!/^\d+$/.test(env[name])) throw new Error('Invalid ' + name)
      return name + '=' + env[name] + '\n'
    }).join('')
  const access = `HOST_PIN=${env.HOST_PIN ?? settings.HOST_PIN}\nGUEST_PIN_KEY=${env.GUEST_PIN_KEY ?? settings.GUEST_PIN_KEY}\n`
  const app = 'APP_URL=' + (env.APP_URL ?? settings.APP_URL) + '\n'
  writeFileSync(join(directory, 'api.env'), s3 + signing + limits + access + app + 'HOST=0.0.0.0\nDATABASE_URL=' +
    databaseUrl(settings.DATABASE_URL) + '\n', {mode: 0o600})
  writeFileSync(join(directory, 'worker.env'), s3 + 'S3_SIGNING_ENDPOINT=http://garage:3900\nWORKER_DATABASE_URL=' +
    databaseUrl(settings.WORKER_DATABASE_URL) + '\n', {mode: 0o600})
  compose(['build', 'api'], {stdio: 'inherit'})
  compose(['up', '-d', '--wait', '--pull', 'never', 'api', 'worker'], {stdio: 'inherit'})
}
