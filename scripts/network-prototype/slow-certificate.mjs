import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Simulate a slow disk only in the isolated launcher, on the second network.
const readFile = fs.readFile
let reads = 0
fs.readFile = async (path, options) => {
  if (path === join(process.env.NETWORK_PROTOTYPE_DIR, 'chain.pem') && ++reads === 2) {
    await delay(Number(process.env.TRIAL_CERT_DELAY ?? 10000), undefined, {signal: options?.signal})
  }
  return readFile(path, options)
}
syncBuiltinESMExports()
