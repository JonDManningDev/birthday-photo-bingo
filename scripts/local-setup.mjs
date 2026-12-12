import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {localProjectName} from './local-compose.mts'

// Compose and Garage provision resources before the database can arbitrate game creation.
// A per-project IPC address is released by Windows or Linux even on interrupted setup.
const project = localProjectName(process.env)
const address = (process.platform === 'win32' ? '\\\\.\\pipe\\' : '\0') + project + '-setup'
const lock = createServer()
for (;;) {
  try {
    lock.listen(address)
    await once(lock, 'listening')
    break
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    await delay(250)
  }
}
try {
  for (const step of ['local:services', 'local:migrate', 'local:storage', 'local:party']) {
    execFileSync(process.execPath, [process.env.npm_execpath, 'run', step], {stdio: 'inherit'})
  }
} finally {
  lock.close()
}
