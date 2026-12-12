import { useRef, useState } from 'react'
import type { Language } from '../team-access/language'
import { PhotoImage } from '../PhotoImage'
import styles from './PhotoPreview.module.css'

const labels = {
  en: {open: 'Enlarge photo', close: 'Close photo', failed: 'Your photo was saved. Ask the host to restore its previews.',
    delayed: 'Your photo was saved. The previews are being prepared.'},
  es: {open: 'Ampliar foto', close: 'Cerrar foto', failed: 'Tu foto se guardó. Pídele al anfitrión que recupere las vistas previas.',
    delayed: 'Tu foto se guardó. Se están preparando las vistas previas.'},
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
      <button className="tertiary" type="button" onClick={() => dialog.current?.close()}>{words.close}</button>
      {large && <PhotoImage path={path + '/large'} language={language} alt={title} restoreSession={restoreSession} />}
    </dialog>
  </div>
}
