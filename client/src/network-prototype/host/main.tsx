import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QRCodeCanvas } from 'qrcode.react'
import { Results, type Result } from './Results'
import { PartyDns, type DnsStatus } from './PartyDns'
import styles from '../trial.module.css'

type Status = DnsStatus & {
  settings: 'configured' | 'missing' | 'invalid' | 'no-adapter'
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
    invalid: text('Check ADDRESS, HOSTNAME and PORT in settings.env', 'Revisa ADDRESS, HOSTNAME y PORT en settings.env'),
    'no-adapter': text('No adapter with that address', 'Ningún adaptador tiene esa dirección'),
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
  const [busy, setBusy] = useState(false)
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
        setStatus(await response.json())
        timer = window.setTimeout(refresh, 1500)
      } catch {
        if (!controller.signal.aborted) setState('error')
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [state, busy])

  async function recheck() {
    setBusy(true)
    const response = await fetch('/api/recheck', {method: 'POST'}).catch(() => null)
    if (!response?.ok) setState('error')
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
    {status?.runId && state !== 'stopped' && <div className={styles.connection}>
      {spanish ? 'Código de prueba' : 'Run code'}
      <strong aria-label={spanish ? 'Código de prueba' : 'Run code'}>{status.runId}</strong>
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
