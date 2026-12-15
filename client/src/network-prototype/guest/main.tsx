import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ProbeControl } from './ProbeControl'
import { PhotoTransfer } from './PhotoTransfer'
import { useTrial, type Trial } from './session'
import { Gallery } from './Gallery'
import styles from '../trial.module.css'

function Photos({trial, spanish}: {trial: Trial, spanish: boolean}) {
  const [photo, setPhoto] = useState<string>()
  const language = spanish ? 'es' : 'en'
  return <>
    <PhotoTransfer trial={trial} language={language} uploaded={setPhoto} />
    <Gallery trial={trial} language={language} latest={photo} />
  </>
}

function Guest() {
  const [spanish, setSpanish] = useState(navigator.language.startsWith('es'))
  const {trial, connection, missing, reconnect, probe, toggleProbe} = useTrial()
  const checking = connection === 'checking'
  const testing = ['starting', 'armed', 'retrying'].includes(probe)
  const connected = connection === 'connected'
  const text = (en: string, es: string) => spanish ? es : en
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])

  return <main className={styles.trial}>
    <button onClick={() => setSpanish(!spanish)}>{text('Español', 'English')}</button>
    <h1>{text('Party Wi-Fi', 'Wifi de la fiesta')}</h1>
    <section role="status" className={styles.connection + ' ' + styles.guestStatus}>
      <div hidden={!checking}>{text('Connecting…', 'Conectando…')}</div>
      <div hidden={connection !== 'failed'}>
        <h2>{text('Could not connect', 'No se pudo conectar')}</h2>
        <p>{text('Join the party Wi-Fi and try again. The party link may still be updating.',
          'Conéctate al wifi de la fiesta y vuelve a intentarlo. Puede que el enlace siga actualizándose.')}</p>
      </div>
      <div hidden={!connected}>
        <h2>{text('Connected', 'Conectado')}</h2>
        <strong>{connected && trial?.runId}</strong>
        <p>{text('Check that this code matches the one on the host computer.',
          'Comprueba que este código coincida con el de la computadora del anfitrión.')}</p>
      </div>
    </section>
    <button aria-disabled={checking || testing} onClick={() => !checking && !testing && reconnect()}>
      {connected ? text('Reconnect', 'Reconectar') : text('Try again', 'Reintentar')}
    </button>
    {connected && <ProbeControl state={probe} testing={testing} spanish={spanish} toggle={toggleProbe} />}
    {missing && <p role="alert">{text('Some results did not reach the dashboard.',
      'Algunos resultados no llegaron al panel.')}</p>}
    {trial && <div hidden={!connected}><Photos key={trial.scope} trial={trial} spanish={spanish} /></div>}
  </main>
}

createRoot(document.getElementById('root')!).render(<Guest />)
