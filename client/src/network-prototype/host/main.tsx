import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import styles from '../trial.module.css'

type Status = {
  settings: 'configured' | 'missing' | 'invalid' | 'no-adapter'
  adapter?: string
  address?: string
  port?: number
  guestUrl?: string
  dns?: 'match' | 'mismatch' | 'unavailable'
  certificate?: 'valid' | 'invalid'
  listener?: 'ready' | 'bind-failed' | 'off'
}

function Diagnostics({ status, spanish }: { status: Status, spanish: boolean }) {
  const text = (en: string, es: string) => spanish ? es : en
  const settings = {
    missing: text('Missing settings.env', 'Falta settings.env'),
    invalid: text('Check ADDRESS, HOSTNAME and PORT in settings.env', 'Revisa ADDRESS, HOSTNAME y PORT en settings.env'),
    'no-adapter': text('No adapter with that address', 'Ningún adaptador tiene esa dirección'),
    configured: text('Configured', 'Configurado'),
  }
  const dns = {
    match: text('Matches the selected address', 'Coincide con la dirección seleccionada'),
    mismatch: text('Resolves to another address', 'Apunta a otra dirección'),
    unavailable: text('Lookup failed', 'Falló la consulta'),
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
    <dt>DNS</dt>
    <dd>{status.dns ? dns[status.dns] : unchecked}</dd>
    <dt>{text('Certificate', 'Certificado')}</dt>
    <dd>{status.certificate ? certificate[status.certificate] : unchecked}</dd>
    <dt>HTTPS</dt>
    <dd>{listener[status.listener ?? 'off']}</dd>
    <dt>{text('Guest connectivity', 'Conexión de invitados')}</dt>
    <dd>{text('Unverified', 'Sin verificar')}</dd>
  </dl>
}

function Dashboard() {
  const [spanish, setSpanish] = useState(navigator.language.startsWith('es'))
  const [status, setStatus] = useState<Status>()
  const [state, setState] = useState<'running' | 'stopping' | 'stopped' | 'error'>('running')
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])
  useEffect(() => {
    fetch('/api/status').then(response => response.json()).then(setStatus)
      .catch(() => setState('error'))
  }, [])

  async function stop() {
    setState('stopping')
    const response = await fetch('/api/stop', { method: 'POST' }).catch(() => null)
    setState(response?.ok ? 'stopped' : 'error')
  }

  return <main className={styles.trial}>
    <button onClick={() => setSpanish(!spanish)}>{spanish ? 'English' : 'Español'}</button>
    <h1>{spanish ? 'Prueba de red' : 'Network trial'}</h1>
    {status && state !== 'stopped' && <Diagnostics status={status} spanish={spanish} />}
    <p role="status">
      {!status && state === 'running' && (spanish ? 'Comprobando…' : 'Checking…')}
      {state === 'stopped' && (spanish ? 'Prueba detenida' : 'Trial stopped')}
      {state === 'stopping' && (spanish ? 'Deteniendo…' : 'Stopping…')}
      {state === 'error' && (spanish ? 'Error de conexión' : 'Connection failed')}
    </p>
    <button disabled={state === 'stopping' || state === 'stopped'} onClick={stop}>
      {spanish ? 'Detener prueba' : 'Stop trial'}
    </button>
  </main>
}

createRoot(document.getElementById('root')!).render(<Dashboard />)
