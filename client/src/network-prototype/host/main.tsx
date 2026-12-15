import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QRCodeCanvas } from 'qrcode.react'
import { Results, type Result } from './Results'
import type { ProbeState } from './MoveResults'
import { PartyDns, type DnsStatus } from './PartyDns'
import { CloudflareAccess } from './CloudflareAccess'
import styles from '../trial.module.css'

type Status = DnsStatus & {
  probe?: {number: number, state: ProbeState}
  networks: {id: string, adapter: string, address: string, recommended: boolean}[]
  changed: boolean
  recovery?: 'disconnected' | 'changed' | 'restored' | 'address'
  selection?: string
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

function Diagnostics({ status, spanish, confirming }: { status: Status, spanish: boolean, confirming: boolean }) {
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
  return <dl aria-hidden={confirming} className={confirming ? styles.skeleton : undefined}>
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
    <dd role="status" className={styles.verification}>
      {status.remoteDevices ? <>
        <span>{text('Guest connection verified', 'Conexión de invitados verificada')}</span>
        <small>{text('Remote sessions', 'Sesiones remotas')} · {status.remoteDevices}</small>
      </> : <>
        <span>{text('Unverified', 'Sin verificar')}</span>
        <small>{text('You can continue. Check the link from a phone on the party Wi-Fi.',
          'Puedes continuar. Prueba el enlace desde un teléfono en el wifi de la fiesta.')}</small>
      </>}
    </dd>
  </dl>
}

function Dashboard() {
  const [spanish, setSpanish] = useState(navigator.language.startsWith('es'))
  const [status, setStatus] = useState<Status>()
  const [reviewing, setReviewing] = useState(false)
  const [selection, setSelection] = useState<string>()
  const [action, setAction] = useState<'scan' | 'confirm' | 'recheck' | 'cancel-probe'>()
  const busy = !!action
  const focusRun = useRef(false)
  const code = useRef<HTMLElement>(null)
  useEffect(() => {
    if (status?.listener === 'ready' && focusRun.current) {
      code.current?.focus()
      focusRun.current = false
    }
  }, [status?.runId, status?.listener, reviewing])
  const [state, setState] = useState<'running' | 'stopping' | 'stopped' | 'error' | 'refreshing'>('running')
  const uncertain = state === 'error' || state === 'refreshing'
  const hideEvidence = action === 'confirm' || uncertain
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])
  useEffect(() => {
    if ((state !== 'running' && state !== 'refreshing') || busy) return
    const controller = new AbortController()
    let timer: number
    async function refresh() {
      try {
        const response = await fetch('/api/status', {signal: controller.signal})
        if (!response.ok) throw new Error()
        const next = await response.json()
        if (controller.signal.aborted) return
        setStatus(next)
        if (state === 'refreshing') {
          setState('running')
          return
        }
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
  const selectionHeaders: Record<string, string> = status?.selection ? {'x-network-selection': status.selection} : {}
  async function checkNetwork(id?: string, review = true) {
    if (busy || state !== 'running') return
    setAction(id ? 'confirm' : 'scan')
    try {
      const response = await fetch('/api/network/confirm', {method: 'POST',
        headers: {...selectionHeaders, 'content-type': 'application/json'}, body: JSON.stringify({id})})
      if (response.status === 409) {
        // The launcher may have noticed a change while this dashboard was idle.
        // Refresh the proposals without replaying a confirmation.
        const current = await fetch('/api/status')
        if (!current.ok) throw new Error()
        setStatus(await current.json())
        setReviewing(review)
        return
      }
      if (!response.ok) throw new Error()
      const next: Status = await response.json()
      setSelection(next.networks.find(network => network.address === next.address)?.id)
      setReviewing(review && (!id || next.changed || next.listener !== 'ready'))
      focusRun.current = Boolean(id && !next.changed && next.listener === 'ready')
      setStatus(next)
    } catch {
      setState(current => current === 'running' ? 'error' : current)
    } finally {
      setAction(undefined)
    }
  }

  function guidance() {
    if (uncertain) return null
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

  function networkMessage() {
    if (uncertain) return null
    if (action === 'scan') return guidance()
    if (status?.listener === 'bind-failed' || status?.certificate === 'invalid') {
      const changed = status.recovery === 'address' ? (spanish ? 'Cambió la dirección. ' : 'Address changed. ') : ''
      return changed + guidance() + (spanish ? ' Elige Cambiar red.' : ' Choose Change network.')
    }
    if (status?.recovery === 'disconnected') return spanish
      ? 'Red desconectada. Acceso de invitados en pausa. Vuelve a conectar la red o elige Cambiar red.'
      : 'Network disconnected. Guest access paused. Reconnect or choose Change network.'
    if (status?.recovery === 'changed') return spanish
      ? 'La red cambió o no se reconoce. Acceso de invitados en pausa. Elige Cambiar red y confirma.'
      : 'Network changed or unrecognized. Guest access paused. Choose Change network and confirm.'
    if (status?.listener !== 'ready') return spanish
      ? 'Acceso de invitados en pausa. Cambia de red para continuar.'
      : 'Guest access paused. Change network to continue.'
    if (status.recovery === 'address') return spanish
      ? 'Cambió la dirección. Revisa el registro A antes de actualizar el DNS.'
      : 'Address changed. Review the A record before updating DNS.'
    if (status.recovery === 'restored') return spanish
      ? 'Red reconectada. Vuelve a probar el enlace con un teléfono.'
      : 'Network reconnected. Test the link again with a phone.'
  }

  async function runAction(path: 'recheck' | 'cancel-probe') {
    if (busy || state !== 'running') return
    setAction(path)
    const headers = path === 'recheck' ? selectionHeaders : {'x-trial-probe': String(status?.probe?.number)}
    const response = await fetch('/api/' + path, {method: 'POST', headers}).catch(() => null)
    if (!response?.ok && response?.status !== 409) setState(current => current === 'running' ? 'error' : current)
    setAction(undefined)
  }

  async function stop() {
    setState('stopping')
    const response = await fetch('/api/stop', { method: 'POST' }).catch(() => null)
    setState(response?.ok ? 'stopped' : 'error')
  }

  return <main className={styles.trial + ' ' + styles.dashboard}>
    <button onClick={() => setSpanish(!spanish)}>{spanish ? 'English' : 'Español'}</button>
    <h1>{spanish ? 'Prueba de red' : 'Network trial'}</h1>
    {status?.runId && !reviewing && state !== 'stopped' && <div>
      <button aria-disabled={busy} onClick={() => checkNetwork()}>{spanish ? 'Cambiar red' : 'Change network'}</button>
      <p role="status">{networkMessage()}</p>
    </div>}
    {status?.settings === 'configured' && (!status.runId || reviewing) && state !== 'stopped' &&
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
          {status.runId && <button aria-disabled={busy} onClick={() => checkNetwork(undefined, false)}>
            {spanish ? 'Cancelar' : 'Cancel'}
          </button>}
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
    {status && state !== 'stopped' && <Diagnostics
      status={status} spanish={spanish} confirming={hideEvidence} />}
    {status?.runId && state !== 'stopped' && <section>
      <h2>{spanish ? 'Prueba de conexión' : 'Connection test'}</h2>
      <div className={styles.guestStatus} role="status">
        <div hidden={status.probe?.state === 'armed' || status.probe?.state === 'cancelled'}>{spanish
          ? 'Antes de cambiar de red, inicia la prueba en el teléfono que volverá a conectarse.'
          : 'Before moving, begin the test on the returning phone.'}</div>
        <div hidden={status.probe?.state !== 'armed'}>{spanish
          ? 'Prueba activa. Deja la página visible y la pantalla encendida al medir.'
          : 'Test armed. Keep the page visible and screen awake during measurement.'}</div>
        <div hidden={status.probe?.state !== 'cancelled'}>{spanish
          ? 'Medición cancelada. Vuelve a conectar el teléfono e inicia otra prueba.'
          : 'Measurement cancelled. Reconnect the phone and begin another test.'}</div>
      </div>
      <button aria-disabled={busy || status.probe?.state !== 'armed'}
        onClick={() => status.probe?.state === 'armed' && runAction('cancel-probe')}>
        {spanish ? 'Cancelar medición' : 'Cancel measurement'}
      </button>
      <p>{spanish ? 'Cancelar no revierte el cambio de DNS.' : 'Cancelling does not undo a DNS update.'}</p>
    </section>}
    {status?.guestUrl && state !== 'stopped' && <CloudflareAccess key={status.selection} selection={status.selection} spanish={spanish}
      destination={status.address} disabled={reviewing || busy || state !== 'running' || status.listener !== 'ready'} />}
    {status?.guestUrl && status.address && state !== 'stopped' &&
      <div className={hideEvidence ? styles.skeleton : undefined} aria-hidden={hideEvidence} inert={hideEvidence}>
        <PartyDns status={hideEvidence ? {...status, networkReady: false} : status} spanish={spanish} recheck={() => runAction('recheck')} />
      </div>}
    <p role="status">
      {((!status && state === 'running') || state === 'refreshing') && (spanish ? 'Comprobando…' : 'Checking…')}
      {state === 'stopped' && (spanish ? 'Prueba detenida' : 'Trial stopped')}
      {state === 'stopping' && (spanish ? 'Deteniendo…' : 'Stopping…')}
      {state === 'error' && (spanish ? 'Error de conexión' : 'Connection failed')}
    </p>
    {state === 'error' && <button onClick={() => setState('refreshing')}>{spanish ? 'Reintentar' : 'Try again'}</button>}
    <button disabled={state === 'stopping' || state === 'stopped'} onClick={stop}>
      {spanish ? 'Detener prueba' : 'Stop trial'}
    </button>
    {status && state !== 'stopped' && <Results status={status} spanish={spanish} pending={hideEvidence} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<Dashboard />)
