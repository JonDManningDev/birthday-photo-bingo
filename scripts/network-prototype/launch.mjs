import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { build } from 'vite'
import { startNetworkPrototype } from '../../server/src/network-prototype/start.ts'

async function bundle(view) {
  const { output } = await build({
    root: resolve('client/src/network-prototype', view),
    configFile: false,
    publicDir: false,
    envFile: false,
    build: { write: false },
  })
  return new Map(output.map(file => [file.fileName, file.type === 'chunk' ? file.code : file.source]))
}

const trial = await startNetworkPrototype({
  directory: resolve(process.env.NETWORK_PROTOTYPE_DIR ?? '.local/network-prototype'),
  loopback: process.env.NETWORK_PROTOTYPE_LOOPBACK === '1',
  host: await bundle('host'),
  guest: await bundle('guest'),
})

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, trial.stop)
console.log('Dashboard: ' + trial.origin)
if (!process.argv.includes('--no-open')) {
  const open = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  execFile(open, [trial.origin], error => {
    if (error) console.log('If the dashboard did not open, visit ' + trial.origin)
  })
}
