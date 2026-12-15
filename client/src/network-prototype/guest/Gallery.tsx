import { useEffect, useRef, useState } from 'react'
import type { Language } from '../../team-access/language'
import type { Trial } from './session'
import styles from './Gallery.module.css'

function Thumbnail({id, number, language, trial}: {
  id: string, number: number, language: Language, trial: Trial
}) {
  const {record, request} = trial
  const es = language === 'es'
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'retrying'>('loading')
  const [retries, setRetries] = useState(0)
  function finish(ok: boolean, retry = retries) {
    record({stage: ok ? 'displayed' : 'thumbnailFailed', id, retries: retry})
    setState(ok ? 'ready' : 'failed')
  }

  const ready = state === 'ready'
  const path = '/api/photos/' + id
  const label = (es ? 'Abrir foto ' : 'Open photo ') + number
  const thumbnail = path + '/thumbnail'
  async function retry() {
    setRetries(1)
    setState('retrying')
    try {
      const response = await request(thumbnail, {method: 'POST', signal: AbortSignal.timeout(15000)})
      if (response.ok) setState('loading')
      else finish(false, 1)
    } catch {
      finish(false, 1)
    }
  }

  const failed = state === 'failed'
  const retrying = state === 'retrying'
  return <li className={styles.tile}>
    <div className={styles.failure} aria-hidden={!failed}>
      <p role="alert">{es ? 'Miniatura no disponible. Foto guardada.' : 'Thumbnail unavailable. Photo saved.'}</p>
      <button onClick={retry} disabled={!failed}>{es ? 'Reintentar miniatura' : 'Retry thumbnail'}</button>
    </div>
    <a href={ready ? path : undefined} aria-label={ready ? label : undefined} target="_blank" rel="noopener"
      className={styles.link} aria-hidden={failed}>
      <div className={styles.preview}>
        {!failed && !retrying && <img src={thumbnail} alt="" onLoad={() => finish(true)} onError={() => finish(false)} />}
      </div>
      <span role="status">{ready ? label : retrying ? (es ? 'Reintentando…' : 'Retrying…')
        : es ? 'Cargando miniatura…' : 'Loading thumbnail…'}</span>
    </a>
  </li>
}

export function Gallery({language, latest, trial}: {
  language: Language, latest: string | undefined, trial: Trial
}) {
  const {record, request} = trial
  const es = language === 'es'
  const [photos, setPhotos] = useState<string[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const recovering = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setFailed(false)
      try {
        const result = await request('/api/gallery', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), cache: 'no-store',
        })
        if (!result.ok) throw new Error()
        const ids = await result.json()
        if (controller.signal.aborted) return
        setPhotos(ids)
        if (recovering.current) record({stage: 'galleryRecovered', retries: 1})
        recovering.current = false
      } catch {
        if (controller.signal.aborted) return
        record({stage: 'galleryFailed', retries: recovering.current ? 1 : 0})
        recovering.current = true
        setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [latest, attempt, trial])

  return <section>
    <h2>{es ? 'Mis fotos' : 'My photos'}</h2>
    {failed && <>
      <p role="alert">{es ? 'No se pudieron cargar tus fotos.' : 'Could not load your photos.'}</p>
      <button onClick={() => setAttempt(value => value + 1)}>{es ? 'Reintentar galería' : 'Retry gallery'}</button>
    </>}
    {!failed && !photos && <p role="status">{es ? 'Cargando fotos…' : 'Loading photos…'}</p>}
    {!failed && photos?.length === 0 && <p>{es ? 'Todavía no hay fotos.' : 'No photos yet.'}</p>}
    <ul className={styles.grid}>
      {photos?.map((id, index) => <Thumbnail trial={trial} key={trial.listener + id} id={id} number={index + 1} language={language} />)}
    </ul>
  </section>
}
