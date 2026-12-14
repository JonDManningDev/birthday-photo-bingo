import { useEffect, useState } from 'react'
import type { Language } from '../../team-access/language'
import styles from './Gallery.module.css'

function Thumbnail({id, number, language}: {id: string, number: number, language: Language}) {
  const es = language === 'es'
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'retrying'>('loading')
  const ready = state === 'ready'
  const path = '/api/photos/' + id
  const label = (es ? 'Abrir foto ' : 'Open photo ') + number
  const thumbnail = path + '/thumbnail'
  async function retry() {
    setState('retrying')
    try {
      const response = await fetch(thumbnail, {method: 'POST', signal: AbortSignal.timeout(15000)})
      setState(response.ok ? 'loading' : 'failed')
    } catch {
      setState('failed')
    }
  }

  if (state === 'failed') return <li>
    <p role="alert">{es ? 'Miniatura no disponible. Foto guardada.' : 'Thumbnail unavailable. Photo saved.'}</p>
    <button onClick={retry}>{es ? 'Reintentar miniatura' : 'Retry thumbnail'}</button>
  </li>
  if (state === 'retrying') return <li role="status">{es ? 'Reintentando…' : 'Retrying…'}</li>
  return <li>
    <a href={ready ? path : undefined} aria-label={ready ? label : undefined} target="_blank" rel="noopener" className={styles.link}>
      <img src={thumbnail} alt="" onLoad={() => setState('ready')} onError={() => setState('failed')} />
      <span role="status">{ready ? label : es ? 'Cargando miniatura…' : 'Loading thumbnail…'}</span>
    </a>
  </li>
}

export function Gallery({language, latest}: {language: Language, latest: string | undefined}) {
  const es = language === 'es'
  const [photos, setPhotos] = useState<string[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setFailed(false)
      try {
        const result = await fetch('/api/gallery', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), cache: 'no-store',
        })
        if (!result.ok) throw new Error()
        const ids = await result.json()
        if (!controller.signal.aborted) setPhotos(ids)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [latest, attempt])

  return <section>
    <h2>{es ? 'Mis fotos' : 'My photos'}</h2>
    {failed && <>
      <p role="alert">{es ? 'No se pudieron cargar tus fotos.' : 'Could not load your photos.'}</p>
      <button onClick={() => setAttempt(value => value + 1)}>{es ? 'Reintentar galería' : 'Retry gallery'}</button>
    </>}
    {!failed && !photos && <p role="status">{es ? 'Cargando fotos…' : 'Loading photos…'}</p>}
    {!failed && photos?.length === 0 && <p>{es ? 'Todavía no hay fotos.' : 'No photos yet.'}</p>}
    <ul className={styles.grid}>
      {photos?.map((id, index) => <Thumbnail key={id} id={id} number={index + 1} language={language} />)}
    </ul>
  </section>
}
