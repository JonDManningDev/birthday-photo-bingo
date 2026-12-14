import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PhotoTransfer } from './PhotoTransfer'
import { connectionResult, report } from './results'
import { Gallery } from './Gallery'
import styles from '../trial.module.css'

function Guest() {
  const [spanish, setSpanish] = useState(navigator.language.startsWith('es'))
  const [runId, setRunId] = useState<string | null>()
  const [photo, setPhoto] = useState<string>()
  const [missing, setMissing] = useState(false)
  const retries = useRef(0)
  const [attempt, setAttempt] = useState(0)
  const text = (en: string, es: string) => spanish ? es : en
  useEffect(() => { document.documentElement.lang = spanish ? 'es' : 'en' }, [spanish])

  function record(result: object) {
    void report(result).then(ok => { if (!ok) setMissing(true) })
  }

  function reconnect() {
    setPhoto(undefined)
    setRunId(undefined)
    setAttempt(value => value + 1)
  }

  useEffect(() => {
    const controller = new AbortController()
    async function connect() {
      try {
        const start = performance.now()
        const response = await fetch('/api/connect', {
          method: 'POST', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (controller.signal.aborted) return
        setRunId(result.runId)
        record(connectionResult(performance.now() - start, retries.current))
        retries.current = 0
      } catch {
        if (!controller.signal.aborted) {
          retries.current++
          setRunId(null)
        }
      }
    }
    void connect()
    function restored(event: PageTransitionEvent) {
      if (event.persisted) reconnect()
    }
    window.addEventListener('pageshow', restored)
    return () => { controller.abort(); window.removeEventListener('pageshow', restored) }
  }, [attempt])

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
    {runId && <PhotoTransfer record={record} language={spanish ? 'es' : 'en'} uploaded={setPhoto} />}
    {runId && <Gallery record={record} language={spanish ? 'es' : 'en'} latest={photo} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<Guest />)
