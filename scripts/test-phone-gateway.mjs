import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import net from 'node:net'
import {createInterface} from 'node:readline'

export async function startPhoneGateway(t, {env}) {
  env.BINGO_PHONE_HOST = '127.0.0.1'
  const listeners = []
  try {
    for (const name of ['BINGO_PHONE_APP_PORT', 'BINGO_PHONE_STORAGE_PORT', 'BINGO_PHONE_CERT_PORT', 'PORT']) {
      const listener = net.createServer().listen(0, env.BINGO_PHONE_HOST)
      await once(listener, 'listening')
      listeners.push(listener)
      env[name] = String(listener.address().port)
    }
  } finally {
    await Promise.all(listeners.map((listener) => new Promise((resolve) => listener.close(resolve))))
  }
  execFileSync(process.execPath, ['scripts/local-services.mjs', 'phone-cors'], { env })
  const gateway = spawn(process.execPath, ['--import', 'tsx', 'scripts/local-phone.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    if (gateway.exitCode === null && gateway.signalCode === null) {
      const exit = once(gateway, 'exit')
      gateway.kill()
      await exit
    }
  })
  const lines = createInterface({ input: gateway.stdout })
  let ready = false
  for await (const line of lines) {
    if (line.startsWith('Phone probe ready')) {
      ready = true
      break
    }
  }
  assert.ok(ready, 'gateway exited before it was ready')
  return 'https://127.0.0.1:' + env.BINGO_PHONE_APP_PORT
}
