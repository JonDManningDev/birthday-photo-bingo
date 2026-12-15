import { Move } from '../move.js'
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

  async function recheck(selection: string | undefined, saved: boolean) {
    if (listener?.guest) await verifyNetwork()
    const move = moves.at(-1)
    if (!dns || pending || stopping || selection !== selected?.id || !move) return false
    if (saved) {
      if (move.manualSaveMs !== null) return false
      move.manualSaveMs = move.elapsed()
      trial.probe.dispatch(move, move.manualSaveMs)
    }
    dns.recheck(saved ? 'save' : 'manual')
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
  function checkAccess() {
    if (config.settings !== 'configured') return {state: 'unexpected'}
    return checkCloudflare(options.directory, new URL(config.guestUrl).hostname, shutdown.signal)
  }
  return {readStatus, confirm, recheck, closeGuest, checkAccess}
}
