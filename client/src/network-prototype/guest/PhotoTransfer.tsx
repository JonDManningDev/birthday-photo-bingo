import { useState } from 'react'
import { PhotoInputs } from '../../photo-uploads/PhotoPicker'
import { uploadCopy } from '../../photo-uploads/language'
import { prepareGalleryPhoto } from '../../photo-uploads/preparationQueue'
import type { Language } from '../../team-access/language'
import styles from './Photos.module.css'

type Transfer = {stage: 'preparing' | 'uploading' | 'invalid'}
  | {stage: 'failed', jpeg: Blob}
  | {stage: 'decoder', file: File}

export function PhotoTransfer({language, uploaded}: {language: Language, uploaded: (id: string) => void}) {
  const words = uploadCopy[language]
  const [transfer, setTransfer] = useState<Transfer>()
  const pending = transfer?.stage === 'preparing' || transfer?.stage === 'uploading'

  async function upload(jpeg: Blob) {
    setTransfer({stage: 'uploading'})
    try {
      const response = await fetch('/api/photos', {method: 'POST', body: jpeg, signal: AbortSignal.timeout(60000)})
      if (!response.ok) throw new Error()
      const {id} = await response.json()
      uploaded(id)
      setTransfer(undefined)
    } catch {
      setTransfer({stage: 'failed', jpeg})
    }
  }

  async function prepare(file: File) {
    setTransfer({stage: 'preparing'})
    try {
      const jpeg = await prepareGalleryPhoto(file, new AbortController().signal)
      await upload(jpeg)
    } catch (error) {
      setTransfer(error instanceof DOMException && error.name === 'HeicDownloadError'
        ? {stage: 'decoder', file} : {stage: 'invalid'})
    }
  }

  return <section className={styles.transfer}>
    <h2>{words.title}</h2>
    <p>{language === 'es' ? 'Elige una foto de prueba. Solo se enviará el JPEG preparado.'
      : 'Choose a disposable test photo. Only the prepared JPEG will be sent.'}</p>
    <PhotoInputs language={language} setFile={prepare} disabled={pending} />
    <div role="status">{transfer && words[transfer.stage]}</div>
    {transfer?.stage === 'decoder' && <button onClick={() => prepare(transfer.file)}>{words.retryPreparation}</button>}
    {transfer?.stage === 'failed' && <button onClick={() => upload(transfer.jpeg)}>{words.retry}</button>}
  </section>
}
