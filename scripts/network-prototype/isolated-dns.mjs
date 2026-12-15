import dns from 'node:dns/promises'
import { syncBuiltinESMExports } from 'node:module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

if (process.env.FAST_TRIAL_CLOCK) {
  const schedule = globalThis.setTimeout
  globalThis.setTimeout = (fn, ms, ...args) => schedule(fn, ms >= 1000 ? ms / 40 : ms, ...args)
}

// Preload only in the disposable launcher process. Neither the OS resolver
// nor an authoritative server is contacted for the test zone.
const lookup = dns.lookup
async function reply(key) {
  const answers = JSON.parse(readFileSync(join(process.env.NETWORK_PROTOTYPE_DIR, 'dns.json'), 'utf8'))
  if (answers.delay && key === 'host') await delay(answers.delay)
  const value = answers[key]
  if (!Array.isArray(value)) throw Object.assign(new Error(), {code: value})
  return value
}
dns.lookup = async (name, options) => name === 'trial.example.test'
  ? (await reply('host')).map(address => ({address, family: 4})) : lookup(name, options)
dns.Resolver = class {
  async resolveNs(name) {
    if (name === 'example.test') return ['a.example.test', 'b.example.test']
    throw Object.assign(new Error(), {code: 'ENODATA'})
  }
  setServers([server]) {
    this.server = server
  }
  async resolve4(name) {
    if (name === 'a.example.test') return ['192.0.2.1']
    if (name === 'b.example.test') return ['192.0.2.2']
    if (name !== 'trial.example.test') throw new Error()
    return reply(this.server === '192.0.2.1' ? 'a' : 'b')
  }
}
syncBuiltinESMExports()
