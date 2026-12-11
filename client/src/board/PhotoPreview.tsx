import { useEffect, useRef, useState } from 'react'
import type { Language } from '../team-access/language'
import { copy } from '../team-access/language'
import styles from './PhotoPreview.module.css'

const labels = {
  en: {open: 'Enlarge photo', close: 'Close photo', failed: 'Your photo was saved. Ask the host to restore its previews.',
    delayed: 'Your photo was saved. The previews are being prepared.', unavailable: 'The preview could not be loaded.'},
  es: {open: 'Ampliar foto', close: 'Cerrar foto', failed: 'Tu foto se guardó. Pídele al anfitrión que recupere las vistas previas.',
    delayed: 'Tu foto se guardó. Se están preparando las vistas previas.', unavailable: 'No se pudo cargar la vista previa.'},
}

export function PhotoPreview({gameId, boardId, versionId, status, title, language, restoreSession}: {
  gameId: string, boardId: string, versionId: string, status: string | null, title: string, language: Language, restoreSession: () => void,
}) {
  const [large, setLarge] = useState(false)
  const thumb = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const words = labels[language]
  if (status !== 'ready') return <p role={status === 'failed' ? 'alert' : undefined}>{status === 'failed' ? words.failed : words.delayed}</p>
  const path = '/api/games/' + encodeURIComponent(gameId) + '/boards/' + encodeURIComponent(boardId) +
    '/photos/' + encodeURIComponent(versionId)
  return <div className={styles.preview}>
    <PhotoImage path={path + '/thumbnail'} language={language} alt="" restoreSession={restoreSession}
      renderImage={image => <button type="button" aria-label={words.open} ref={thumb} className={styles.thumbnail}
        onClick={() => { dialog.current?.showModal(); setLarge(true) }}>{image}<span>{words.open}</span></button>} />
    <dialog ref={dialog} className={styles.viewer} aria-label={title}
      onKeyDown={event => event.stopPropagation()}
      onClose={() => {setLarge(false); thumb.current?.focus()}}>
      <button type="button" onClick={() => dialog.current?.close()}>{words.close}</button>
      {large && <PhotoImage path={path + '/large'} language={language} alt={title} restoreSession={restoreSession} />}
    </dialog>
  </div>
}

function PhotoImage({path, language, alt, restoreSession, renderImage}: {
  path: string, language: Language, alt: string, restoreSession: () => void,
  renderImage?: (image: React.ReactElement) => React.ReactElement,
}) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [request, setRequest] = useState(0)
  const renewed = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', signal: controller.signal})
        if (controller.signal.aborted) return
        if (response.status === 401 || response.status === 403) return restoreSession()
        if (!response.ok) throw new Error('Photo unavailable')
        const grant = await response.json()
        if (!controller.signal.aborted) setUrl(grant.url)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void read()
    return () => controller.abort()
  }, [path, request, restoreSession])
  function retry() {
    setFailed(false)
    setUrl('')
    setRequest(value => value + 1)
  }
  if (failed) return <div role="alert"><p>{labels[language].unavailable}</p>
    <button onClick={() => { renewed.current = false; retry() }}>{copy[language].retry}</button></div>
  if (!url) return <p role="status">{copy[language].loading}</p>
  const image = <img src={url} alt={alt} referrerPolicy="no-referrer" onError={() => {
    if (renewed.current) setFailed(true)
    else {renewed.current = true; retry()}
  }} />
  return renderImage ? renderImage(image) : image
}
