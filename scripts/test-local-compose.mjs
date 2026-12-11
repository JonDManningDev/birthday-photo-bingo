import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { test } from 'node:test'

// Replace the Docker CLI at the process boundary. Even a regression cannot contact a daemon.
const dockerStub = `
  import childProcess from 'node:child_process'
  import { syncBuiltinESMExports } from 'node:module'
  childProcess.execFileSync = (command, args) => {
    if (command === 'docker' && args[0] === 'context' && args[1] === 'inspect') {
      if (process.env.DOCKER_CONTEXT && !args.includes(process.env.DOCKER_CONTEXT)) {
        throw new Error('Inspected a different Docker context')
      }
      return process.env.TEST_CONTEXT_HOST
    }
    console.log('Docker command:', JSON.stringify(args))
    return ''
  }
  syncBuiltinESMExports()
`

const project = 'birthday-photo-bingo-test-stub'
function removeVolumes(settings) {
  return spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(dockerStub),
    'scripts/local-services.mjs', 'destroy-volumes',
  ], {
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: '', DOCKER_CONTEXT: '', BINGO_LOCAL_PROJECT: project, ...settings },
  })
}

test('volume removal refuses a remote Docker host or context before invoking Compose', () => {
  for (const settings of [
    { DOCKER_HOST: 'ssh://docker@example.invalid' },
    { DOCKER_CONTEXT: 'remote', DOCKER_HOST: 'unix:///var/run/docker.sock', TEST_CONTEXT_HOST: 'tcp://example.invalid:2376' },
    { TEST_CONTEXT_HOST: 'npipe:////example.invalid/pipe/docker_engine' },
  ]) {
    const result = removeVolumes(settings)
    assert.doesNotMatch(result.stdout, /Docker command:/)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /local Docker endpoint/)
  }
})

test('volume removal pins the resolved local daemon, Compose file and project', () => {
  for (const settings of [
    { DOCKER_HOST: 'unix:///var/run/docker.sock' },
    { DOCKER_CONTEXT: 'desktop-linux', TEST_CONTEXT_HOST: 'npipe:////./pipe/dockerDesktopLinuxEngine' },
    { TEST_CONTEXT_HOST: 'unix:///home/user/.docker/run/docker.sock' },
    { DOCKER_HOST: 'tcp://127.0.0.1:2375' },
  ]) {
    const result = removeVolumes(settings)
    assert.equal(result.status, 0, result.stderr)
    const expected = ['--host', settings.DOCKER_HOST ?? settings.TEST_CONTEXT_HOST,
      'compose', '-f', resolve('compose.yaml'), '-p', project, '--profile', 'media', 'down', '--volumes']
    assert.ok(result.stdout.includes('Docker command: ' + JSON.stringify(expected)))
  }
})
