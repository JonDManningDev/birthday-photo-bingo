import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'

type Network = {
  adapter: string
  guid: string
  profile: string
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
$routes = Get-NetRoute -AddressFamily IPv4 | Where-Object {
  $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.State -eq 'Alive'
}
$profiles = Get-NetConnectionProfile
$addresses = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.AddressState -eq 'Preferred' -and !$_.SkipAsSource
}
$rows = foreach ($card in Get-NetAdapter) {
  $index = $card.ifIndex
  $profile = $profiles | Where-Object InterfaceIndex -eq $index | Select-Object -First 1
  $metric = $routes | Where-Object InterfaceIndex -eq $index | ForEach-Object {
    [int]$_.RouteMetric + [int]$_.InterfaceMetric
  } | Sort-Object | Select-Object -First 1
  foreach ($ip in $addresses | Where-Object InterfaceIndex -eq $index) {
    [pscustomobject]@{
      adapter = $card.Name
      guid = $card.InterfaceGuid
      profile = if ($profile) { $profile.InstanceID + '|' + $profile.Name } else { '' }
      address = $ip.IPAddress
      interfaceType = [int]$card.InterfaceType
      connected = $card.Status -eq 'Up'
      physical = $card.HardwareInterface -and !$card.Virtual
      metric = $metric
    }
  }
}
ConvertTo-Json -InputObject @($rows) -Compress
`

async function windowsNetworks(signal?: AbortSignal): Promise<Network[]> {
  const {stdout} = await promisify(execFile)('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', inventory], {windowsHide: true, timeout: 12000, signal})
  return JSON.parse(stdout)
}

export async function scanNetworks({directory, loopback}: {directory: string, loopback: boolean}, signal?: AbortSignal) {
  const networks: Network[] = loopback
    ? JSON.parse(await readFile(join(directory, 'loopback.json'), {encoding: 'utf8', signal}))
    : await windowsNetworks(signal)
  const allowed = loopback ? /^127\./ : /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/
  return networks.filter(network => network.connected && network.physical
    && (network.interfaceType === 6 || network.interfaceType === 71)
    && isIPv4(network.address) && allowed.test(network.address)
    // An address shared by two active adapters cannot isolate a listener.
    && !networks.some(other => other.connected && other.guid !== network.guid && other.address === network.address))
    .map(network => ({...network, id: randomUUID()}))
}
