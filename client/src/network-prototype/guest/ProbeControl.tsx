import type { ProbeState } from './probe'
import styles from '../trial.module.css'

const messages = {
  idle: ['Before switching Wi-Fi, start the test on the returning phone.', 'Antes de cambiar de wifi, inicia la prueba en el teléfono que volverá a conectarse.'],
  starting: ['Starting test…', 'Iniciando la prueba…'],
  armed: ['Test armed. Keep this page open and the screen awake.', 'Prueba activa. Mantén esta página visible y la pantalla encendida.'],
  retrying: ['Retrying the party link…', 'Reintentando la conexión…'],
  verified: ['Destination verified.', 'Destino verificado.'],
  expired: ['Test timed out. Start again.', 'Se agotó el tiempo. Vuelve a empezar.'],
  failed: ['Reconnect on the phone and try again.', 'Vuelve a conectarte en el teléfono e inténtalo de nuevo.'],
  cancelled: ['Test cancelled.', 'Prueba cancelada.'],
}

export function ProbeControl({state, testing, spanish, toggle}: {
  state: ProbeState, testing: boolean, spanish: boolean, toggle: () => void
}) {
  const index = spanish ? 1 : 0
  return <section className={styles.connection}>
    <div role="status" className={styles.guestStatus}>
      {Object.entries(messages).map(([key, message]) => <div hidden={state !== key} key={key}>{message[index]}</div>)}
    </div>
    <button onClick={toggle}>{testing ? (spanish ? 'Cancelar prueba' : 'Cancel test')
      : (spanish ? 'Iniciar prueba de conexión' : 'Begin connection test')}</button>
  </section>
}
