import { execFileSync, type StdioOptions } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { localComposeProject, root } from './local-compose.mjs'

export function disposableProject() {
  const { compose, directory, env } = localComposeProject({
    ...process.env,
    BINGO_LOCAL_PROJECT: 'birthday-photo-bingo-test-' + randomUUID(),
    BINGO_MEDIA_PORT: '0',
    BINGO_POSTGRES_PORT: '0',
    BINGO_S3_PORT: '0',
  })
  delete env.BINGO_S3_ENDPOINT
  delete env.BINGO_S3_SIGNING_ENDPOINT
  const run = (command: string, stdio: StdioOptions = 'inherit', ...args: string[]) =>
    execFileSync(process.execPath, [process.env.npm_execpath!, 'run', command, ...(args.length ? ['--', ...args] : [])], { cwd: root, env, stdio })
  const settings = (file: string) => parseEnv(readFileSync(join(directory, file), 'utf8'))
  const cleanup = () => {
    if (existsSync(directory)) {
      compose(['--profile', 'media', 'down', '--volumes'], { stdio: 'inherit' })
      rmSync(directory, { recursive: true })
    }
  }
  return { compose, env, run, settings, cleanup }
}
