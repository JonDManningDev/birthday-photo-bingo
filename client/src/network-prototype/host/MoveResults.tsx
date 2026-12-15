import { Fragment } from 'react'
import styles from './Results.module.css'

export type Move = {
  order: number
  alias: string
  trigger: 'automatic' | 'confirmation'
  testOnly: boolean
  freshMs: number | null
  returningMs: number | null
  listenerMs: number | null
  manualSaveMs: number | null
  hostMs: number | null
  authoritativeMs: number | null
}

type Attempt = 'unknown' | 'prompt' | 'late' | 'gap' | 'persistent'
type Trust = 'unconfirmed' | 'test-only' | 'warning' | 'ordinary'
export type Observations = {
  trust?: Trust
  returningObservation?: Attempt
  freshObservation?: Attempt
}

export function summarize(move: Move, observations: Observations = {}) {
  const {returningObservation = 'unknown', freshObservation = 'unknown'} = observations
  const {returningMs, freshMs} = move
  const persistent = returningObservation === 'persistent' || freshObservation === 'persistent'
  const slowerMs = returningObservation === 'prompt' && freshObservation === 'prompt'
    && returningMs !== null && freshMs !== null ? Math.max(returningMs, freshMs) : null
  const rating = persistent ? 'reassess' : slowerMs === null ? 'repeat'
    : slowerMs <= 60000 ? 'excellent' : slowerMs <= 120000 ? 'acceptable'
      : slowerMs <= 300000 ? 'investigate' : 'reassess'
  return {
    ...move, trust: move.testOnly ? 'test-only' : observations.trust ?? 'unconfirmed',
    returningObservation, freshObservation,
    returningUpperBound: returningObservation === 'late' && returningMs !== null,
    freshUpperBound: freshObservation === 'late' && freshMs !== null,
    slowerMs, rating,
  } as const
}

export function MoveResults({move, remote, spanish, observe}: {
  move: ReturnType<typeof summarize>
  remote: boolean
  spanish: boolean
  observe: (update: Observations) => void
}) {
  const text = (en: string, es: string) => spanish ? es : en
  const ratings = {
    excellent: text('Excellent', 'Excelente'),
    acceptable: text('Acceptable', 'Aceptable'),
    investigate: text('Investigate', 'Investigar'),
    reassess: text('Reassess', 'Reevaluar'),
    repeat: text('Inconclusive. Repeat the check.', 'Sin conclusión. Repite la prueba.'),
  }
  function timing(label: string, value: number | null, upperBound = false) {
    return <Fragment>
      <dt>{label}</dt>
      <dd>{upperBound && text('Upper bound · ', 'Límite superior · ')}
        {value === null ? text('Unmeasured', 'Sin medición') : Math.ceil(value) + ' ms'}</dd>
    </Fragment>
  }
  return <section aria-labelledby={'move-' + move.order}>
    <h3 id={'move-' + move.order}>{text('Network', 'Red')} {move.alias} · {text('Step', 'Paso')} {move.order}</h3>
    <p>{move.trigger === 'automatic' ? text('From automatic recovery', 'Desde la recuperación automática')
      : text('From confirmation', 'Desde la confirmación')}</p>
    <dl>
      {timing(text('Listener startup', 'Inicio de HTTPS'), move.listenerMs)}
      {timing(text('Manual DNS save', 'Guardado manual de DNS'), move.manualSaveMs)}
    </dl>
    {move.manualSaveMs !== null && <>
      <p>{text('From the DNS save mark', 'Desde la marca de guardado de DNS')}</p>
      <dl>
        {timing(text('All authorities', 'Todos los servidores autoritativos'), move.authoritativeMs)}
        {timing(text('Host lookup', 'Consulta del equipo'), move.hostMs)}
        {timing(text('Returning browser', 'Navegador que regresa'), move.returningMs, move.returningUpperBound)}
        {timing(text('Fresh browser', 'Navegador nuevo'), move.freshMs, move.freshUpperBound)}
        {timing(text('Slower connection', 'Conexión más lenta'), move.slowerMs)}
      </dl>
      <p>{text(
        'Confirm each browser and run code. Only count attempts begun immediately and retried without delays. Note missed attempts and operator delays separately.',
        'Confirma cada navegador y código. Cuenta solo los intentos iniciados de inmediato y repetidos sin demoras. Anota aparte los intentos perdidos y las demoras del operador.',
      )}</p>
      <div className={styles.actions}>
        {(['returningObservation', 'freshObservation'] as const).map(field => <label key={field}>
          {field === 'returningObservation' ? text('Returning attempt', 'Intento de regreso') : text('Fresh attempt', 'Intento nuevo')}
          <select value={move[field]} onChange={event => observe({[field]: event.target.value as Attempt})}>
            <option value="unknown">{text('Unconfirmed', 'Sin confirmar')}</option>
            <option value="prompt">{text('Prompt and confirmed', 'Inmediato y confirmado')}</option>
            <option value="late">{text('Started late', 'Empezó tarde')}</option>
            <option value="gap">{text('Gap or missed attempt', 'Pausa o intento perdido')}</option>
            <option value="persistent">{text('Persistent failure', 'Fallo persistente')}</option>
          </select>
        </label>)}
      </div>
      <p role="status">{text('Guest timing', 'Tiempo de conexión')} · <strong>{ratings[move.rating]}</strong></p>
    </>}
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
