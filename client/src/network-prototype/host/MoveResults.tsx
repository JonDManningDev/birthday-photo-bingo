import { Fragment } from 'react'
import styles from './Results.module.css'

export type ProbeState = 'armed' | 'verified' | 'cancelled' | 'expired' | 'superseded'

type Update = {
  kind: 'update' | 'restore'
  dispatchMs: number | null
  responseMs: number | null
  authoritativeMs: number | null
  hostMs: number | null
  outcome: 'pending' | 'applied' | 'unchanged' | 'conflict' | 'unknown'
  probe?: {
    acknowledgedMs: number | null
    interruption?: 'suspended' | 'gap' | 'missing'
    state: ProbeState
  }
}

export type Move = {
  order: number
  alias: string
  trigger: 'automatic' | 'confirmation'
  testOnly: boolean
  listenerMs: number | null
  updates: Update[]
}

type Trust = 'unconfirmed' | 'test-only' | 'warning' | 'ordinary'
export type Observations = {trust?: Trust, persistent?: Record<number, boolean>}

function reason(update: Update, persistent: boolean) {
  const {outcome, probe} = update
  if (update.kind === 'restore') return 'restoration'
  if (outcome === 'pending') return 'checking'
  if (outcome !== 'applied') return 'unverified'
  if (!probe) return 'unarmed'
  if (probe.state === 'expired' && persistent) return 'persistent'
  if (probe.state !== 'verified') return probe.state
  return probe.interruption ?? (probe.acknowledgedMs === null ? 'missing' : 'verified')
}

function rate(why: ReturnType<typeof reason>, elapsed?: number | null) {
  if (why === 'restoration') return 'untimed'
  if (why === 'checking' || why === 'armed') return 'pending'
  if (why === 'persistent') return 'reassess'
  if (why !== 'verified' || elapsed == null) return 'repeat'
  if (elapsed <= 60000) return 'excellent'
  if (elapsed <= 120000) return 'acceptable'
  return elapsed <= 300000 ? 'investigate' : 'reassess'
}

export function summarize(move: Move, observations: Observations = {}) {
  return {
    ...move, trust: move.testOnly ? 'test-only' : observations.trust ?? 'unconfirmed',
    updates: move.updates.map((update, index) => {
      const why = reason(update, observations.persistent?.[index] ?? false)
      return {...update, reason: why, rating: rate(why, update.probe?.acknowledgedMs)} as const
    }),
  }
}

export function MoveResults({move, remote, spanish, observe}: {
  move: ReturnType<typeof summarize>
  remote: boolean
  spanish: boolean
  observe: (update: Observations) => void
}) {
  const text = (en: string, es: string) => spanish ? es : en
  const reasons = {
    restoration: '',
    checking: text('Checking the update.', 'Comprobando la actualización.'),
    unverified: text('Update unverified. Check access.', 'Cambio sin verificar. Comprueba el acceso.'),
    unarmed: text('Arm the phone before moving.', 'Activa la prueba antes del cambio.'),
    armed: text('Waiting for the returning phone.', 'Esperando el teléfono que regresa.'),
    cancelled: text('Test cancelled.', 'Prueba cancelada.'),
    superseded: text('Listener changed during the test.', 'Cambió el servidor durante la prueba.'),
    expired: text('Test expired.', 'Prueba vencida.'),
    persistent: text('Persistent failure reported.', 'Fallo persistente registrado.'),
    suspended: text('Phone page hidden during timing.', 'La página se ocultó durante la medición.'),
    gap: text('Long gap between attempts.', 'Pausa larga entre intentos.'),
    missing: text('Missing phone samples.', 'Faltan muestras del teléfono.'),
    verified: text('Based on T4 only.', 'Solo se evalúa T4.'),
  }
  const ratings = {
    excellent: text('Excellent', 'Excelente'),
    acceptable: text('Acceptable', 'Aceptable'),
    investigate: text('Investigate', 'Investigar'),
    reassess: text('Reassess', 'Reevaluar'),
    repeat: text('Inconclusive. Repeat the move.', 'Sin conclusión. Repite el cambio.'),
    pending: text('Measuring…', 'Midiendo…'),
    untimed: text('Restoration without timing', 'Restauración sin medición'),
  }
  function timing(label: string, value: number | null) {
    return <Fragment>
      <dt>{label}</dt>
      <dd>{value === null ? text('Unknown', 'Sin datos') : Math.ceil(value) + ' ms'}</dd>
    </Fragment>
  }
  return <section aria-labelledby={'move-' + move.order}>
    <h3 id={'move-' + move.order}>{text('Network', 'Red')} {move.alias} · {text('Step', 'Paso')} {move.order}</h3>
    <p>{move.trigger === 'automatic' ? text('From automatic recovery', 'Desde la recuperación automática')
      : text('From confirmation', 'Desde la confirmación')}</p>
    <dl>{timing(text('Listener startup', 'Inicio de HTTPS'), move.listenerMs)}</dl>
    {move.updates.map((update, index) => <div key={index}>
      <h4>{text('Attempt', 'Intento')} {index + 1}</h4>
      {update.kind === 'update' && <>
        <dl>{timing(text('T0 · Dispatch from step start', 'T0 · Envío desde el inicio del paso'), update.dispatchMs)}</dl>
        <p>{text('Elapsed from T0', 'Tiempo desde T0')}</p>
        <dl>
          {timing(text('T1 · Provider reply', 'T1 · Respuesta del proveedor'), update.responseMs)}
          {timing(text('T2 · All authorities', 'T2 · Todos los servidores autoritativos'), update.authoritativeMs)}
          {timing(text('T3 · Host lookup', 'T3 · Consulta del equipo'), update.hostMs)}
          {timing(text('T4 · Returning phone', 'T4 · Teléfono que regresa'), update.probe?.acknowledgedMs ?? null)}
        </dl>
      </>}
      <p className={styles.progress} role="status">{text('Guest timing', 'Tiempo de conexión')} · <strong>{ratings[update.rating]}</strong>{' '}
        {reasons[update.reason]}</p>
      {(update.reason === 'persistent' || update.reason === 'expired') && <label>
        <input type="checkbox" checked={update.reason === 'persistent'}
          onChange={event => observe({persistent: {[index]: event.target.checked}})} />
        {text('Persistent failure observed', 'Se observó un fallo persistente')}
      </label>}
    </div>)}
    <div className={styles.actions}>
      <label>{text('Browser trust observed by host', 'Confianza del navegador observada por el anfitrión')}
        <select disabled={move.testOnly} value={move.trust} onChange={event => observe({trust: event.target.value as Trust})}>
          <option value="unconfirmed">{text('Unconfirmed', 'Sin confirmar')}</option>
          <option value="test-only">{text('Test trust only', 'Solo para pruebas')}</option>
          <option value="warning">{text('Certificate warning', 'Advertencia de certificado')}</option>
          {remote && <option value="ordinary">{text('No warning or special setup', 'Sin advertencia ni configuración especial')}</option>}
        </select>
      </label>
    </div>
  </section>
}
