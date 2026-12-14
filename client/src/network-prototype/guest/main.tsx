import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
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
  const {trial, missing, reconnect} = useTrial()
  const runId = trial && trial.runId
  const text = (en: string, es: string) => spanish ? es : en
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])

  return <main className={styles.trial}>
    <button onClick={() => setSpanish(!spanish)}>{text('Español', 'English')}</button>
    <h1>{text('Party Wi-Fi', 'Wifi de la fiesta')}</h1>
    <section role="status" className={styles.connection}>
      {runId === undefined && text('Connecting…', 'Conectando…')}
      {runId === null && <>
        <h2>{text('Could not connect', 'No se pudo conectar')}</h2>
        <p>{text('Check your party Wi-Fi connection and ask the host if the trial is running.',
          'Revisa la conexión al wifi de la fiesta y pregunta al anfitrión si la prueba sigue activa.')}</p>
      </>}
      {runId && <>
        <h2>{text('Connected', 'Conectado')}</h2>
        <strong>{runId}</strong>
        <p>{text('Check that this code matches the one on the host computer.',
          'Comprueba que este código coincida con el de la computadora del anfitrión.')}</p>
      </>}
    </section>
    {missing && <p role="alert">{text('Some results did not reach the dashboard.',
      'Algunos resultados no llegaron al panel.')}</p>}
    {runId === null && <button onClick={reconnect}>{text('Try again', 'Reintentar')}</button>}
    {trial && <Photos key={trial.scope} trial={trial} spanish={spanish} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<Guest />)
