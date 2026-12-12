import { useId, useRef, useState } from 'react'
import type { Language } from '../team-access/language'
import { PhotoImage } from '../PhotoImage'
import styles from './PhotoPreview.module.css'

const labels = {
  en: {open: 'Enlarge photo', close: 'Close photo', failed: 'Your photo was saved. Ask the host to restore its previews.',
    pending: 'Preparing thumbnail…', unavailable: 'Thumbnail unavailable',
    delayed: 'Your photo was saved. The previews are being prepared.'},
  es: {open: 'Ampliar foto', close: 'Cerrar foto', failed: 'Tu foto se guardó. Pídele al anfitrión que recupere las vistas previas.',
    pending: 'Preparando miniatura…', unavailable: 'Miniatura no disponible',
    delayed: 'Tu foto se guardó. Se están preparando las vistas previas.'},
}

export function PhotoPreview({gameId, boardId, versionId, status, galleryAvailable, title, language, restoreSession}: {
  galleryAvailable: boolean,
  gameId: string, boardId: string, versionId: string, status: string | null, title: string, language: Language, restoreSession: () => void,
}) {
  const [large, setLarge] = useState(false)
  const thumb = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const words = labels[language]
  const description = useId()
  if (!galleryAvailable) return <p role={status === 'failed' ? 'alert' : undefined}>{status === 'failed' ? words.failed : words.delayed}</p>
  const path = '/api/games/' + encodeURIComponent(gameId) + '/boards/' + encodeURIComponent(boardId) +
    '/photos/' + encodeURIComponent(versionId)
  return <div className={styles.preview}>
    <button type="button" aria-label={words.open} aria-describedby={description} ref={thumb} className={styles.thumbnail}
      onClick={() => { dialog.current?.showModal(); setLarge(true) }}>
      <span id={description} aria-live="polite" className={styles.frame}>
        {status === 'ready'
          ? <PhotoImage path={path + '/thumbnail'} language={language} alt="" restoreSession={restoreSession}
              fallback={<span>{words.unavailable}</span>} />
          : status === 'failed' ? words.unavailable : words.pending}
      </span>
      <span>{words.open}</span>
    </button>
    <dialog ref={dialog} className={styles.viewer} aria-label={title}
      onKeyDown={event => event.stopPropagation()}
      onClose={() => {setLarge(false); thumb.current?.focus()}}>
      <button className="tertiary" type="button" onClick={() => dialog.current?.close()}>{words.close}</button>
      {large && <PhotoImage path={path + '/large'} language={language} alt={title} restoreSession={restoreSession} />}
    </dialog>
  </div>
}
