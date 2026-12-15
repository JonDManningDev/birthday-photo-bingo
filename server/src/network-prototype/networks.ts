import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

type Network = {
  adapter: string
  guid: string
  profile: string
  networkId?: string
  address: string
  interfaceType: number
  connected: boolean
  physical: boolean
  metric: number | null
}

// Read one snapshot of the active IPv4 configuration. The profile stays on
// the host and distinguishes a change of Wi-Fi on the same physical adapter.
const inventory = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
while ($null -ne [Console]::ReadLine()) {
  $routes = Get-NetRoute -AddressFamily IPv4 | Where-Object {
    $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.State -eq 'Alive'
  }
  $addresses = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.AddressState -eq 'Preferred' -and !$_.SkipAsSource
  }
  $cards = Get-NetAdapter
  $profiles = Get-NetConnectionProfile
  # A connection can lack a usable profile. Keep the network GUID separate
  # so it can validate a manual confirmation without enabling auto-resume.
  $identities = @{}
  foreach ($item in [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetHostNames()) {
    $adapter = $item.IPInformation.NetworkAdapter
    $networkId = $adapter.NetworkItem.NetworkId
    if ($networkId -and $networkId -ne [guid]::Empty) {
      $identities[$adapter.NetworkAdapterId] = $networkId.ToString()
    }
  }
  $rows = foreach ($card in $cards) {
    $index = $card.ifIndex
    $profile = @($profiles | Where-Object InterfaceIndex -eq $index)
    $id = [guid]::Empty
    $known = $profile.Count -eq 1 -and [guid]::TryParse($profile[0].InstanceID, [ref]$id) -and $id -ne [guid]::Empty
    $metric = $routes | Where-Object InterfaceIndex -eq $index | ForEach-Object {
      [int]$_.RouteMetric + [int]$_.InterfaceMetric
    } | Sort-Object | Select-Object -First 1
    foreach ($ip in $addresses | Where-Object InterfaceIndex -eq $index) {
      [pscustomobject]@{
        adapter = $card.Name
        guid = $card.InterfaceGuid
        networkId = $identities[[guid]$card.InterfaceGuid]
        profile = if ($known) { $id.ToString() + '|' + $profile[0].Name } else { '' }
        address = $ip.IPAddress
        interfaceType = [int]$card.InterfaceType
        connected = $card.Status -eq 'Up'
        physical = $card.HardwareInterface -and !$card.Virtual
        metric = $metric
      }
    }
  }
  [Console]::WriteLine((ConvertTo-Json -InputObject @($rows) -Compress))
}
`

// Reuse the Windows network cmdlets between snapshots. One blank line
// requests one snapshot. Neither input nor output is evaluated as code.
function windowsScanner() {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', inventory],
    {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']})
  const lines = createInterface({input: child.stdout})
  const replies = lines[Symbol.asyncIterator]()
  child.on('error', () => lines.close())
  child.stdin.on('error', () => child.kill())
  return {
    close: () => child.kill(),
    async scan(): Promise<Network[]> {
      const timeout = setTimeout(() => child.kill(), 12000)
      try {
        child.stdin.write('\n')
        const reply = await replies.next()
        if (reply.done) throw new Error('Network scan unavailable')
        return JSON.parse(reply.value)
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}

export function createNetworkScanner({directory, loopback}: {directory: string, loopback: boolean}, signal: AbortSignal) {
  let windows: ReturnType<typeof windowsScanner> | undefined
  signal.addEventListener('abort', () => windows?.close(), {once: true})
  return async () => {
    try {
      signal.throwIfAborted()
      const networks: Network[] = loopback
        ? JSON.parse(await readFile(join(directory, 'loopback.json'), {encoding: 'utf8', signal}))
        : await (windows ??= windowsScanner()).scan()
      return eligible(networks, loopback)
    } catch {
      windows?.close()
      windows = undefined
      return []
    }
  }
}

function eligible(networks: Network[], loopback: boolean) {
  const allowed = loopback ? /^127\./ : /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/
  return networks.filter(network => network.connected && network.physical
    && network.guid?.trim() && (network.profile?.trim() || network.networkId?.trim())
    && (network.interfaceType === 6 || network.interfaceType === 71)
    && isIPv4(network.address) && allowed.test(network.address)
    // An address shared by two active adapters cannot isolate a listener.
    && !networks.some(other => other.connected && other.guid !== network.guid && other.address === network.address))
    .map(network => ({...network, id: randomUUID()}))
}
