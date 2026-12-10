import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))

export function localProjectName(env: NodeJS.ProcessEnv) {
  const project = env.BINGO_LOCAL_PROJECT ?? 'birthday-photo-bingo'
  if (project !== 'birthday-photo-bingo' && !/^birthday-photo-bingo-test-[a-z0-9][a-z0-9-]*$/.test(project)) {
    throw new Error('Use birthday-photo-bingo or birthday-photo-bingo-test-<id> as BINGO_LOCAL_PROJECT.')
  }
  return project
}

export function localComposeProject(source: NodeJS.ProcessEnv) {
  const env = { ...source }
  const project = localProjectName(env)
  const disposable = project !== 'birthday-photo-bingo'
  if (disposable) {
    env.BINGO_POSTGRES_PORT ??= '0'
    env.BINGO_S3_PORT ??= '0'
  }

  // An explicitly selected context takes precedence over DOCKER_HOST.
  const context = env.DOCKER_CONTEXT
  let host = env.DOCKER_HOST
  if (context || !host) {
    host = execFileSync('docker', [
      'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', ...(context ? [context] : []),
    ], { env, encoding: 'utf8' }).trim()
  }
  const unixSocket = /^unix:\/\/\/[^/\\]/.test(host)
  const localPipe = /^npipe:\/\/\/\/\.\/pipe\/[\w.-]+$/i.test(host)
  const loopback = /^tcp:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+$/i.test(host)
  if (!unixSocket && !localPipe && !loopback) {
    throw new Error('Select a local Docker endpoint for the birthday-photo-bingo project.')
  }
  delete env.DOCKER_CONTEXT
  env.DOCKER_HOST = host
  const compose = (args: string[], options: Pick<ExecFileSyncOptionsWithStringEncoding, 'input' | 'stdio'> = {}) =>
    execFileSync('docker', ['--host', host, 'compose', '-f', join(root, 'compose.yaml'), '-p', project, ...args], {
      cwd: root, env, encoding: 'utf8', ...options,
    })
  return { project, disposable, directory: join(root, '.local', project), env, compose }
}
