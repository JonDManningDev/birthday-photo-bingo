import { randomUUID } from 'node:crypto'
import { Move, type DnsUpdate } from '../move.js'
import { checkCloudflare } from './cloudflare.js'
import { monitorDns } from '../dns.js'
import { createNetworkScanner } from '../networks.js'
import type { Configuration, Listener, Settings } from '../types.js'
import type { createTrial } from '../service.js'

export async function createDashboardService(
  options: {directory: string, loopback: boolean},
  config: Settings,
  trial: ReturnType<typeof createTrial>,
  bind: (move: Move, config: Configuration, chosen: {address: string, adapter: string}, signal: AbortSignal,
    stillAvailable: () => Promise<boolean>, admit: () => Promise<boolean>) => Promise<Listener | undefined>,
) {
  const shutdown = new AbortController()
  const scanNetworks = createNetworkScanner(options, shutdown.signal)
  let networks = config.settings === 'configured' ? await scanNetworks() : []
  let changed = false
  type Network = (typeof networks)[number]
  let selected: Network | undefined
  let approved: Network | undefined
  let recovery: 'disconnected' | 'changed' | 'restored' | 'address' | undefined
  let listener: Listener | undefined
  let started = false
  let pending: Promise<void> | undefined
  let stopping = false
  const moves: Move[] = []
  const aliases = new Map<string, string>()
  let dns: ReturnType<typeof monitorDns> | undefined
  function status() {
    const metric = Math.min(...networks.map(network => network.metric ?? Infinity))
    const preferred = networks.filter(network => network.metric === metric)
    const recommendation = networks.length === 1 ? networks[0] : preferred.length === 1 ? preferred[0] : undefined
    return {...config, ...listener?.status, changed, recovery, selection: selected?.id, runId: started ? trial.runId : undefined,
      probe: trial.probe.status, devices: trial.sessions.size, remoteDevices: pending ? 0 : listener?.remote?.size ?? 0, results: trial.results,
      moves, ...dns?.status,
      networkReady: !pending && listener?.guest?.listening() === true && listener.status.certificate === 'valid' && !!dns?.matches,
      networks: networks.map(({id, adapter, address}) => ({id, adapter, address, recommended: id === recommendation?.id}))}
  }
  async function readStatus() {
    if (listener?.guest) await verifyNetwork()
    return status()
  }
  async function retire() {
    const previous = moves.at(-1)
    if (previous) trial.probe.stop(previous)
    dns?.stop()
    dns = undefined
    selected = undefined
    const guest = listener?.guest
    listener = undefined
    await guest?.close()
  }
  function available(fresh: Network[], choice: Network) {
    return fresh.some(current => current.guid === choice.guid && current.adapter === choice.adapter
      && current.address === choice.address && current.profile === choice.profile && current.networkId === choice.networkId)
  }
  async function activate(config: Configuration, chosen: Network, start: number, trigger: 'confirmation' | 'automatic') {
    selected = chosen
    const profile = chosen.profile || chosen.id
    const alias = aliases.get(profile) ?? ('ABCDEFGHIJKLMNOPQRSTUVWXYZ'[aliases.size] ?? 'N' + (aliases.size + 1))
    aliases.set(profile, alias)
    const move = new Move(start, moves.length + 1, alias, trigger, options.loopback)
    moves.push(move)
    dns = monitorDns(new URL(config.guestUrl).hostname, chosen.address, move)
    listener = await bind(move, config, chosen, shutdown.signal, async () => {
      const fresh = await scanNetworks()
      if (stopping) return false
      if (available(fresh, chosen)) return true
      networks = fresh
      changed = true
      recovery = fresh.length ? 'changed' : 'disconnected'
      return false
    }, async () => {
      await verifyNetwork()
      return !pending && !stopping && selected === chosen && !!listener?.guest
    })
    if (!listener) return retire()
    move.listener = listener.status.listener
    move.certificate = listener.status.certificate
    if (listener.guest) move.listenerMs = move.elapsed()
    started ||= !!listener.guest
    if (listener.guest) approved = chosen
  }
  async function select(config: Configuration, chosen?: Network) {
    // A manual action supersedes the in-flight scan and takes its own snapshot.
    const start = performance.now()
    await scanning
    const fresh = await scanNetworks()
    if (stopping) return
    networks = fresh
    changed = Boolean(chosen && !available(fresh, chosen))
    if (!chosen || changed) {
      if (selected && !available(fresh, selected)) {
        recovery = fresh.length ? 'changed' : 'disconnected'
        await retire()
      }
      return
    }
    await retire()
    if (stopping) return
    approved = undefined
    recovery = undefined
    await activate(config, chosen, start, 'confirmation')
  }

  async function recover(config: Configuration, fresh: Network[], previous: Network) {
    const start = performance.now()
    const matches = fresh.filter(network => previous.profile?.trim() && previous.guid?.trim()
      && network.guid === previous.guid && network.profile === previous.profile && network.networkId === previous.networkId)
    const reason = fresh.length ? 'changed' : 'disconnected'
    // Leave the host's proposal intact during review. Confirm always takes a fresh snapshot.
    if (!selected && matches.length !== 1 && recovery === reason) return
    networks = fresh
    changed = false
    recovery = reason
    await retire()
    const destination = matches[0]
    if (stopping || !destination || matches.length !== 1) return
    recovery = destination.address === previous.address ? 'restored' : 'address'
    await activate(config, destination, start, 'automatic')
  }
  let scanning: Promise<void> | undefined
  let queued: Promise<void> | undefined
  // Batch concurrent requests, but never admit one on a snapshot started
  // before it arrived. The Windows reader accepts one scan at a time.
  function verifyNetwork() {
    queued ??= Promise.resolve(scanning).then(() => {
      queued = undefined
      scanning = inspect()
      return scanning
    })
    return queued
  }
  async function inspect() {
    if (config.settings !== 'configured' || stopping || pending || !approved) return
    const previous = approved
    const fresh = await scanNetworks()
    if (stopping || pending) return
    if (listener?.guest && Date.now() >= listener.expires) {
      const {guest, status} = listener
      listener = {status: {...status, certificate: 'invalid', listener: 'off'}}
      approved = undefined
      const move = moves.at(-1)
      if (move) {
        trial.probe.stop(move)
        move.certificate = 'invalid'
        move.listener = 'off'
      }
      await guest.close()
      return
    }
    if (selected && available(fresh, selected)) return
    pending = recover(config, fresh, previous)
    try {
      await pending
    } finally {
      pending = undefined
    }
  }
  const timer = setInterval(verifyNetwork, options.loopback ? 500 : 2000)
  async function confirm(id: string | undefined, selection: string | undefined) {
    const chosen = networks.find(network => network.id === id)
    const stale = id !== undefined ? !chosen : selection !== selected?.id
    if (stale || config.settings !== 'configured' || pending || stopping) return
    pending = select(config, chosen)
    try {
      await pending
    } finally {
      pending = undefined
    }
    return status()
  }

  async function recheck(selection: string | undefined) {
    if (listener?.guest) await verifyNetwork()
    const move = moves.at(-1)
    if (!dns || pending || stopping || selection !== selected?.id || !move) return false
    dns.recheck()
    return true
  }

  function cancelProbe(number: string | undefined) {
    const probe = trial.probe.status
    if (probe?.state !== 'armed' || String(probe.number) !== number) return false
    trial.probe.stop()
    return true
  }

  async function closeGuest() {
    stopping = true
    trial.probe.stop()
    shutdown.abort()
    clearInterval(timer)
    dns?.stop()
    await pending
    await retire()
    trial.sessions.clear()
    await trial.photos.close()
  }
  const hostname = config.settings === 'configured' ? new URL(config.guestUrl).hostname : undefined
  let review: {id: string, selection: string, address: string, pin: string, restore: boolean} | undefined
  let restoration: {from: string, to: string, pin: string} | undefined
  let expected: {pin: string, address: string, uncertain?: string} | undefined
  let writing = false
  async function checkAccess() {
    if (!hostname) return {state: 'unexpected'}
    const choice = selected
    const before = expected
    if (writing) return {state: 'unavailable'}
    const current = await checkCloudflare(options.directory, hostname, shutdown.signal)
    if (writing || choice !== selected || before !== expected) return {state: 'unavailable'}
    review = undefined
    if (current.state !== 'readable') return {state: current.state}
    const {address, pin} = current
    // A lost response leaves precisely two possibilities. A later access
    // check must resolve them before another review can authorize a change.
    if (expected && (expected.pin !== pin || (expected.address !== address && expected.uncertain !== address))) {
      return {state: 'unexpected'}
    }
    expected = {address, pin}
    if (!choice || !listener?.guest || choice.address === address
      || (options.loopback && !hostname.endsWith('.test'))) return {state: 'readable', address}
    const restore = restoration?.from === address && restoration.to === choice.address && restoration.pin === pin
    review = {id: randomUUID(), selection: choice.id, address, pin, restore}
    return {state: 'readable', address, review: review.id, ...(restore && {restore})}
  }
  async function updateDns(id: string | undefined, selection: string | undefined, kind: DnsUpdate['kind']) {
    const prior = review
    const choice = selected
    const move = moves.at(-1)
    if (!hostname || !move || writing || !prior || prior.id !== id || !choice || prior.selection !== choice.id) return
    if (selection !== prior.selection || (kind === 'restore' && !prior.restore)) return
    review = undefined
    writing = true
    try {
      const current = await checkCloudflare(options.directory, hostname, shutdown.signal)
      if (current.state !== 'readable' || current.pin !== prior.pin || current.address !== prior.address) return
      await verifyNetwork()
      if (selected !== choice || pending || stopping || !listener?.guest?.listening()
        || listener.status.certificate !== 'valid' || Date.now() >= Math.min(listener.expires, current.expires)) return
      const attempt: DnsUpdate = {kind, dispatchMs: kind === 'update' ? move.elapsed() : null,
        responseMs: null, hostMs: null, authoritativeMs: null, outcome: 'pending'}
      move.updates.push(attempt)
      const response = current.change(choice.address)
      if (attempt.dispatchMs !== null) {
        const probe = trial.probe.dispatch(move, attempt.dispatchMs)
        if (probe) attempt.probe = probe
      }
      dns?.recheck(kind === 'restore' ? 'restore' : 'dispatch')
      attempt.reply = await response
      if (attempt.reply === 'accepted' && attempt.dispatchMs !== null) attempt.responseMs = move.elapsed() - attempt.dispatchMs
      const after = await checkCloudflare(options.directory, hostname, shutdown.signal)
      if (after.state !== 'readable') attempt.outcome = after.state === 'unexpected' ? 'conflict' : 'unknown'
      else if (after.pin !== prior.pin) attempt.outcome = 'conflict'
      else if (after.address === choice.address) attempt.outcome = 'applied'
      else attempt.outcome = after.address === prior.address ? 'unchanged' : 'conflict'
      if (attempt.probe && attempt.outcome !== 'applied') trial.probe.releaseUnverified(attempt.probe)
      if (attempt.outcome === 'applied' || attempt.outcome === 'unknown') {
        restoration = {from: choice.address, to: prior.address, pin: prior.pin}
        expected = attempt.outcome === 'applied' ? {pin: prior.pin, address: choice.address}
          : {pin: prior.pin, address: prior.address, uncertain: choice.address}
      }
      return {outcome: attempt.outcome, reply: attempt.reply}
    } finally {
      writing = false
    }
  }
  return {readStatus, confirm, recheck, cancelProbe, closeGuest, checkAccess, updateDns}
}
