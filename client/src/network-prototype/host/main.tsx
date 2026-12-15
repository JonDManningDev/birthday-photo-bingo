import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QRCodeCanvas } from 'qrcode.react'
import { Results, type Result } from './Results'
import { PartyDns, type DnsStatus } from './PartyDns'
import styles from '../trial.module.css'

type Status = DnsStatus & {
  networks: {id: string, adapter: string, address: string, recommended: boolean}[]
  changed: boolean
  settings: 'configured' | 'missing' | 'invalid'
  runId?: string
  devices?: number
  results?: Result[]
  remoteDevices?: number
  adapter?: string
  address?: string
  port?: number
  guestUrl?: string
  certificate?: 'valid' | 'invalid'
  listener?: 'ready' | 'bind-failed' | 'off'
}

function Invitation({url, spanish}: {url: string, spanish: boolean}) {
  return <section className={styles.invitation}>
    <h2>{spanish ? 'Enlace de la fiesta' : 'Party link'}</h2>
    <QRCodeCanvas aria-label={spanish ? 'Código QR del enlace de la fiesta' : 'QR code for the party link'}
      value={url} marginSize={4} level="M" size={900} style={{width: '100%', height: 'auto'}} />
    <p>{url}</p>
    <p lang="en">Join the party Wi-Fi. Scan the code to test your connection.</p>
    <p lang="es">Conéctate al wifi de la fiesta. Escanea el código para probar tu conexión.</p>
    <button onClick={() => window.print()}>{spanish ? 'Imprimir' : 'Print'}</button>
  </section>
}

function Diagnostics({ status, spanish }: { status: Status, spanish: boolean }) {
  const text = (en: string, es: string) => spanish ? es : en
  const settings = {
    missing: text('Missing settings.env', 'Falta settings.env'),
    invalid: text('Check HOSTNAME and PORT in settings.env', 'Revisa HOSTNAME y PORT en settings.env'),
    configured: text('Configured', 'Configurado'),
  }
  const certificate = {
    valid: text('Name and dates valid', 'Nombre y fechas válidos'),
    invalid: text('Check certificate, name, dates and key', 'Revisa el certificado, nombre, fechas y clave'),
  }
  const listener = {
    ready: text('Listening', 'En espera de conexiones'),
    'bind-failed': text('Could not bind port', 'No se pudo abrir el puerto'),
    off: text('Off', 'Inactivo'),
  }
  const unchecked = text('Not checked', 'Sin comprobar')
  return <dl>
    <dt>{text('Settings', 'Configuración')}</dt>
    <dd>{settings[status.settings]}</dd>
    <dt>{text('Adapter', 'Adaptador')}</dt>
    <dd>{status.adapter ?? '—'}</dd>
    <dt>{text('Private address', 'Dirección privada')}</dt>
    <dd>{status.address ?? '—'}</dd>
    <dt>{text('Port', 'Puerto')}</dt>
    <dd>{status.port ?? '—'}</dd>
    <dt>{text('Party link', 'Enlace de la fiesta')}</dt>
    <dd>{status.guestUrl ?? '—'}</dd>
    <dt>{text('Certificate', 'Certificado')}</dt>
    <dd>{status.certificate ? certificate[status.certificate] : unchecked}</dd>
    <dt>HTTPS</dt>
    <dd>{listener[status.listener ?? 'off']}</dd>
    <dt>{text('Guest connectivity', 'Conexión de invitados')}</dt>
    <dd>{status.remoteDevices ? text('Remote sessions', 'Sesiones remotas') + ' · ' + status.remoteDevices
      : text('Unverified', 'Sin verificar')}</dd>
  </dl>
}

function Dashboard() {
  const [spanish, setSpanish] = useState(navigator.language.startsWith('es'))
  const [status, setStatus] = useState<Status>()
  const [selection, setSelection] = useState<string>()
  const [busy, setBusy] = useState(false)
  const focusRun = useRef(false)
  const code = useRef<HTMLElement>(null)
  useEffect(() => {
    if (status?.runId && focusRun.current) {
      code.current?.focus()
      focusRun.current = false
    }
  }, [status?.runId])
  const [state, setState] = useState<'running' | 'stopping' | 'stopped' | 'error'>('running')
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])
  useEffect(() => {
    if (state !== 'running' || busy) return
    const controller = new AbortController()
    let timer: number
    async function refresh() {
      try {
        const response = await fetch('/api/status', {signal: controller.signal})
        if (!response.ok) throw new Error()
        const next = await response.json()
        if (controller.signal.aborted) return
        setStatus(next)
        timer = window.setTimeout(refresh, 1500)
      } catch {
        if (!controller.signal.aborted) setState('error')
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [state, busy])

  const recommended = status?.networks.find(network => network.recommended)
  const chosen = status?.networks.find(network => network.id === selection)?.id ?? recommended?.id
  async function checkNetwork(id?: string) {
    if (busy || state !== 'running') return
    setBusy(true)
    try {
      const response = await fetch('/api/network/confirm', {method: 'POST',
        headers: {'content-type': 'application/json'}, body: JSON.stringify({id})})
      if (!response.ok) throw new Error()
      const next: Status = await response.json()
      focusRun.current = Boolean(next.runId)
      setStatus(next)
    } catch {
      setState(current => current === 'running' ? 'error' : current)
    } finally {
      setBusy(false)
    }
  }

  function guidance() {
    if (busy) return spanish ? 'Comprobando red…' : 'Checking network…'
    if (!status?.networks.length) return spanish
      ? 'Conéctate al wifi o a Ethernet con una dirección IPv4 privada y vuelve a buscar.'
      : 'Connect to Wi-Fi or Ethernet with a private IPv4 address, then scan again.'
    if (status.changed) return spanish ? 'Cambió la red. Revisa la selección.' : 'Network changed. Review your selection.'
    if (status.listener === 'bind-failed') return spanish
      ? 'Libera el puerto o revisa la dirección y confirma la red de nuevo.'
      : 'Free the port or check the address, then confirm the network again.'
    if (status.certificate === 'invalid') return spanish
      ? 'Restaura el certificado válido y su clave antes de volver a confirmar.'
      : 'Restore the valid certificate and its key before confirming again.'
    if (!recommended) return spanish ? 'Hay varias opciones. Elige la red de la fiesta.' : 'Several options. Choose the party network.'
    return spanish ? 'Confirma la red antes de dar acceso a los invitados.' : 'Confirm the network before opening guest access.'
  }

  async function recheck() {
    if (busy || state !== 'running') return
    setBusy(true)
    const response = await fetch('/api/recheck', {method: 'POST'}).catch(() => null)
    if (!response?.ok) setState(current => current === 'running' ? 'error' : current)
    setBusy(false)
  }

  async function stop() {
    setState('stopping')
    const response = await fetch('/api/stop', { method: 'POST' }).catch(() => null)
    setState(response?.ok ? 'stopped' : 'error')
  }

  return <main className={styles.trial + ' ' + styles.dashboard}>
    <button onClick={() => setSpanish(!spanish)}>{spanish ? 'English' : 'Español'}</button>
    <h1>{spanish ? 'Prueba de red' : 'Network trial'}</h1>
    {status?.settings === 'configured' && status.listener !== 'ready' && state !== 'stopped' &&
      <section className={styles.network}>
        <h2>{spanish ? 'Red de la fiesta' : 'Party network'}</h2>
        {status.networks.map(({id, adapter, address, recommended}) => <label key={id}>
          <input type="radio" name="network" checked={id === chosen} disabled={busy} onChange={() => setSelection(id)} />
          {adapter} · {address}
          {recommended && <strong>{spanish ? 'Recomendada' : 'Recommended'}</strong>}
        </label>)}
        <div className={styles.actions}>
          <button aria-disabled={!chosen || busy} onClick={() => chosen && checkNetwork(chosen)}>
            {spanish ? 'Confirmar red' : 'Confirm network'}
          </button>
          <button aria-disabled={busy} onClick={() => checkNetwork()}>{spanish ? 'Buscar redes' : 'Scan networks'}</button>
        </div>
        <p role="status">{guidance()}</p>
      </section>}
    {status?.runId && state !== 'stopped' && <div className={styles.connection}>
      {spanish ? 'Código de prueba' : 'Run code'}
      <strong ref={code} tabIndex={-1} aria-label={spanish ? 'Código de prueba' : 'Run code'}>{status.runId}</strong>
      <span aria-live="polite">{spanish ? 'Dispositivos en esta prueba' : 'Devices this run'} · {status.devices}</span>
    </div>}
    {status?.listener === 'ready' && status.guestUrl && state !== 'stopped' &&
      <Invitation url={status.guestUrl} spanish={spanish} />}
    {status && state !== 'stopped' && <Diagnostics status={status} spanish={spanish} />}
    {status?.guestUrl && status.address && state !== 'stopped' &&
      <PartyDns hostname={new URL(status.guestUrl).hostname} address={status.address} status={status} spanish={spanish}
        recheck={recheck} />}
    <p role="status">
      {!status && state === 'running' && (spanish ? 'Comprobando…' : 'Checking…')}
      {state === 'stopped' && (spanish ? 'Prueba detenida' : 'Trial stopped')}
      {state === 'stopping' && (spanish ? 'Deteniendo…' : 'Stopping…')}
      {state === 'error' && (spanish ? 'Error de conexión' : 'Connection failed')}
    </p>
    {state === 'error' && <button onClick={() => setState('running')}>{spanish ? 'Reintentar' : 'Try again'}</button>}
    <button disabled={state === 'stopping' || state === 'stopped'} onClick={stop}>
      {spanish ? 'Detener prueba' : 'Stop trial'}
    </button>
    {status && <Results status={status} spanish={spanish} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<Dashboard />)
