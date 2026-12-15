import type { DnsTrigger } from './types.js'
import type { Move } from './move.js'
import { lookup, Resolver } from 'node:dns/promises'

type Answer = {
  result: 'match' | 'mismatch' | 'missing' | 'unavailable'
  addresses: string[]
}

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && (error.code === 'ENOTFOUND' || error.code === 'ENODATA')
}

async function check(address: string, query: () => Promise<string[]>): Promise<Answer> {
  try {
    const addresses = await query()
    const result = !addresses.length ? 'missing'
      : addresses.every(value => value === address) ? 'match' : 'mismatch'
    return {result, addresses}
  } catch (error) {
    return {result: missing(error) ? 'missing' : 'unavailable', addresses: []}
  }
}

async function authorities(hostname: string, address: string, deadline: Promise<undefined>) {
  const discovery = new Resolver({timeout: 1500, tries: 1})
  // A party link may sit several labels below its zone. Only walk up when
  // the closer name has no delegation, never on a transient failure.
  const labels = hostname.split('.')
  while (labels.length > 1) {
    const servers = await Promise.race([discovery.resolveNs(labels.join('.')), deadline]).catch(error => {
      if (missing(error)) return []
      throw error
    })
    if (!servers) return []
    if (servers.length) return Promise.all(servers.sort().map(async name => {
      const unavailable = {name, result: 'unavailable' as const, addresses: []}
      const endpoints = await Promise.race([discovery.resolve4(name), deadline]).catch(() => [])
      if (!endpoints?.length) return unavailable
      const direct = new Resolver({timeout: 1500, tries: 1})
      direct.setServers(endpoints)
      const answer = await Promise.race([check(address, () => direct.resolve4(hostname)), deadline])
      return answer ? {name, ...answer} : unavailable
    }))
    labels.shift()
  }
  return []
}

export function monitorDns(hostname: string, address: string, move: Move) {
  let host: Answer | undefined
  let servers: (Answer & {name: string})[] = []
  const conflicts = new Set<string>()
  let generation = 0
  let checking = false
  let paused = false
  let next: NodeJS.Timeout | undefined

  function stop() {
    if (checking) {
      const active = move.checks.at(-1)
      if (active) active.superseded = true
    }
    generation++
    clearTimeout(next)
  }

  async function run(current: number, remaining: number, trigger: DnsTrigger) {
    checking = true
    const sample = move.beginCheck(trigger)
    const update = move.updates.at(-1)
    const dispatch = update?.dispatchMs
    let timer: NodeJS.Timeout
    const deadline = new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 4000)
      timer.unref()
    })
    const local = check(address, async () => (await lookup(hostname, {family: 4, all: true})).map(row => row.address))
    const [answer, responses] = await Promise.all([
      Promise.race([local, deadline]).then(answer => {
        if (current === generation) {
          sample.host = answer?.result ?? 'unavailable'
          if (update && dispatch != null && sample.host === 'match') update.hostMs ??= move.elapsed() - dispatch
        }
        return answer
      }),
      authorities(hostname, address, deadline).catch(() => []).then(responses => {
        if (current === generation) {
          sample.authorities = responses.map(server => server.result)
          if (update && dispatch != null && responses.length && responses.every(server => server.result === 'match')) {
            update.authoritativeMs ??= move.elapsed() - dispatch
          }
        }
        return responses
      }),
    ]).finally(() => clearTimeout(timer))
    if (current !== generation) return
    host = answer ?? {result: 'unavailable', addresses: []}
    servers = responses
    // A timeout cannot clear a previously observed conflict. A successful
    // delegation lookup can also retire a server that left the zone.
    if (servers.length) {
      for (const name of conflicts) {
        if (!servers.some(server => server.name === name)) conflicts.delete(name)
      }
      for (const server of servers) {
        if (server.result === 'match') conflicts.delete(server.name)
        if (server.result === 'mismatch' || server.result === 'missing') conflicts.add(server.name)
      }
    }
    checking = false
    if (host.result === 'match' && (hostname === 'localhost'
      || (servers.length && servers.every(answer => answer.result === 'match')))) return
    if (remaining === 1) paused = true
    else next = setTimeout(() => run(current, remaining - 1, 'automatic'), move.retryIntervalMs)
  }

  function recheck(trigger: Exclude<DnsTrigger, 'automatic'> = 'manual') {
    stop()
    paused = false
    void run(generation, 25, trigger)
  }

  recheck('startup')
  return {
    recheck,
    stop,
    get matches() {
      return !checking && host?.result === 'match' && !conflicts.size
    },
    get status() {
      return {
        dns: host?.result, hostAnswers: host?.addresses, authorities: servers,
        checkingDns: checking, dnsPaused: paused, dnsConflict: conflicts.size > 0,
      }
    },
  }
}
