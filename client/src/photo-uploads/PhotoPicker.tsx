import { useState } from 'react'
import type { Language } from '../team-access/language'
import { uploadCopy } from './language'
import styles from './PhotoPicker.module.css'

export function PhotoPicker({language, title, back, submit}: {
  language: Language, title: string, back: () => void, submit: (file: File) => void,
}) {
  const words = uploadCopy[language]
  const [file, setFile] = useState<File>()
  return <section className={styles.panel}>
    <h2>{title}</h2>
    {(['camera', 'library'] as const).map(source => <label key={source} className={styles.picker}>
      {words[source]}
      <input type="file" accept="image/*,.heic,.heif" capture={source === 'camera' ? 'environment' : undefined}
        onChange={event => {const selected = event.target.files?.[0]; if (selected) setFile(selected)}} />
    </label>)}
    {file && <p role="status">{file.name}</p>}
    <button className={styles.primary} disabled={!file} onClick={() => { if (file) submit(file) }}>{words.upload}</button>
    <button onClick={back}>{words.back}</button>
  </section>
}
