import {boardCopy} from '../board/language'
import {RouteLink} from '../navigation'
import { useLayoutEffect, useRef } from 'react'
import type { Language } from '../team-access/language'
import type {Draft} from './usePhotoUploads'
import { uploadCopy } from './language'
import styles from './PhotoPicker.module.css'

export function PhotoPicker({language, title, detailHref, back, close, draft, setFile, submit}: {
  draft: Draft | undefined, setFile: (file: File) => void,
  language: Language, title: string, detailHref: string, back: () => void, close: () => void, submit: () => void,
}) {
  const words = uploadCopy[language]
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { heading.current?.focus() }, [])
  return <section className={styles.panel}>
    <div className={styles.top}>
      <h2 ref={heading} tabIndex={-1} className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h2>
      <button className="tertiary close-action" aria-label={boardCopy[language].close} onClick={close}>×</button>
    </div>
    <PhotoInputs language={language} setFile={setFile} />
    <div className={styles.group}>
      <p role="status" aria-atomic="true">
        <span>{words.imageStatus(draft?.name)}</span>
        <span>{draft && words[draft.state]}</span>
      </p>
      <button className={styles.primary} disabled={!draft || draft.state === 'invalid' || draft.state === 'queued'} onClick={submit}>
        {draft?.state === 'decoder' ? draft.requested ? words.retry : words.retryPreparation : words.upload}
      </button>
    </div>
    <div className={styles.group}>
      <RouteLink className="tertiary" href={detailHref} navigate={back}>{words.back}</RouteLink>
    </div>
  </section>
}

export function PhotoInputs({language, setFile, disabled}: {
  language: Language, setFile: (file: File) => void, disabled?: boolean,
}) {
  const words = uploadCopy[language]
  return <div className={styles.group}>
    {(['camera', 'library'] as const).map(source => <label key={source} className={styles.picker}>
      {words[source]}
      <input type="file" disabled={disabled} accept="image/*,.heic,.heif" capture={source === 'camera' ? 'environment' : undefined}
        onChange={event => {
          const selected = event.target.files?.[0]
          if (selected) setFile(selected)
          event.target.value = ''
        }} />
    </label>)}
  </div>
}
