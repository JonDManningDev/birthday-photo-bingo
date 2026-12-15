import styles from './PartyDns.module.css'

type Result = 'match' | 'mismatch' | 'missing' | 'unavailable'
export type Move = {
  order: number
  alias: string
  freshMs: number | null
  returningMs: number | null
  listenerMs: number | null
  manualSaveMs: number | null
  hostMs: number | null
  authoritativeMs: number | null
}

export type DnsStatus = {
  moves: Move[]
  dns?: Result
  hostAnswers?: string[]
  authorities?: {name: string, result: Result, addresses: string[]}[]
  networkReady?: boolean
  checkingDns?: boolean
  dnsPaused?: boolean
  dnsConflict?: boolean
}

export function PartyDns({hostname, address, status, spanish, recheck}: {
  hostname: string, address: string, status: DnsStatus, spanish: boolean, recheck: (action: 'recheck' | 'dns-saved') => void
}) {
  const text = (en: string, es: string) => spanish ? es : en
  const labels = {
    match: text('Matches the selected address', 'Coincide con la dirección seleccionada'),
    mismatch: text('Stale address', 'Dirección desactualizada'),
    missing: text('No A record found', 'Sin registro A'),
    unavailable: text('Check unavailable', 'Consulta no disponible'),
  }
  const pending = text('Network update pending', 'Actualización de red pendiente')
  const checking = text('Checking DNS…', 'Comprobando DNS…')
  const saved = status.moves.at(-1)?.manualSaveMs !== null
  return <div>
    <h2 className={styles.heading} aria-live="polite" data-reserve={pending}>
      <span>{status.checkingDns ? checking : status.networkReady ? text('Network ready', 'Red lista') : pending}</span>
    </h2>
    {hostname !== 'localhost' && <p>{text(
      `Edit the existing A record for ${hostname} in Cloudflare without deleting it. Set the address to ${address}. Keep DNS only and a TTL of 60 seconds.`,
      `Edita el registro A existente de ${hostname} en Cloudflare sin eliminarlo. Usa la dirección ${address}. Conserva Solo DNS y un TTL de 60 segundos.`,
    )}</p>}
    <button aria-disabled={saved} onClick={() => !saved && recheck('dns-saved')}>
      {saved ? text('DNS save marked', 'Guardado de DNS marcado') : text('Mark DNS saved', 'Marcar DNS guardado')}
    </button>{' '}
    <button onClick={() => recheck('recheck')}>{text('Recheck', 'Volver a comprobar')}</button>
    <p aria-live="polite">{status.dnsPaused
      ? text('Automatic checks paused. Recheck to try again.', 'Se pausaron las consultas automáticas. Vuelve a comprobar.')
      : text('During updates we retry every 5 seconds, up to 25 checks.',
        'Durante la actualización repetimos la consulta cada 5 segundos, hasta 25 veces.')}</p>
    <dl>
      <dt>{text('Host resolver', 'DNS del equipo')}</dt>
      <dd>{status.dns ? labels[status.dns] : '…'} {status.hostAnswers?.join(', ')}</dd>
      <dt>{text('Authoritative DNS', 'DNS autoritativo')}</dt>
      {status.authorities?.length ? status.authorities.map(server =>
        <dd key={server.name}>{server.name} · {labels[server.result]} {server.addresses.join(', ')}</dd>)
        : <dd>{status.checkingDns ? '…' : labels.unavailable}</dd>}
    </dl>
    {status.dnsConflict && <p>{text(
      'An authoritative server reported a missing or different address. Check the record and wait for a matching reply.',
      'Un servidor autoritativo no encontró la dirección o indicó otra. Revisa el registro y espera una respuesta que coincida.',
    )}</p>}
    <p>{text(
      'After saving, wait for cached addresses to expire. If checks fail, check your internet connection and try again.',
      'Espera a que caduquen las direcciones en caché después de guardar. Si falla la consulta, revisa la conexión a internet y vuelve a comprobar.',
    )}</p>
    <p>{text(
      'Test the link from a phone on the party Wi-Fi. If it cannot connect, check the firewall and whether Wi-Fi allows devices to reach each other.',
      'Prueba el enlace desde un teléfono en el wifi de la fiesta. Si no conecta, revisa el cortafuegos y si el wifi permite la comunicación entre dispositivos.',
    )}</p>
  </div>
}
