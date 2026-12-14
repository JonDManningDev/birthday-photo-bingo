import { useState } from 'react'
import { PhotoInputs } from '../../photo-uploads/PhotoPicker'
import { uploadCopy } from '../../photo-uploads/language'
import { prepareGalleryPhoto } from '../../photo-uploads/preparationQueue'
import type { Language } from '../../team-access/language'
import { GalleryPhoto } from './GalleryPhoto'
import { TransferMeasurements, type Measurements } from './Measurements'
import type { Trial } from './session'
import styles from './Photos.module.css'

type Fingerprint = {bytes: number, sha256: string}
type Receipt = {id: string, stored: Fingerprint, prepared: Fingerprint}
type Preparation = Pick<Measurements, 'originalBytes' | 'preparedBytes' | 'compressionAttempts' | 'compressionMs'>
type Transfer = {stage: 'preparing' | 'uploading' | 'invalid' | 'loading'}
  | {stage: 'failed' | 'substituted', jpeg: Blob, result: Measurements}
  | {stage: 'decoder', file: File}
  | {stage: 'unavailable' | 'changed', receipt: Receipt, result: Measurements}
  | {stage: 'verified', download: Blob, result: Measurements}

async function fingerprint(jpeg: Blob): Promise<Fingerprint> {
  const bytes = await jpeg.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
  return {bytes: bytes.byteLength, sha256}
}

function matches(a: Fingerprint, b: Fingerprint) {
  return a.bytes === b.bytes && a.sha256 === b.sha256
}

export function PhotoTransfer({language, uploaded, trial}: {
  language: Language, uploaded: (id: string) => void, trial: Trial
}) {
  const {record, request, signal} = trial
  const es = language === 'es'
  const words = {
    ...uploadCopy[language],
    loading: es ? 'Foto subida. Descargando…' : 'Photo uploaded. Downloading…',
    unavailable: es ? 'Foto subida. Falló la descarga.' : 'Photo uploaded. Download failed.',
    substituted: es ? 'El JPEG guardado no coincide con el preparado. Reintenta la subida.'
      : 'Stored JPEG differs from the prepared photo. Retry the upload.',
    changed: es ? 'El JPEG descargado no coincide con el guardado. Reintenta la descarga.'
      : 'Downloaded JPEG differs from the stored file. Retry the download.',
  }
  const [transfer, setTransfer] = useState<Transfer>()
  const [retrying, setRetrying] = useState<'loading' | 'uploading'>()
  const pending = !!retrying || transfer?.stage === 'preparing' || transfer?.stage === 'uploading' || transfer?.stage === 'loading'

  function progress(stage: 'loading' | 'uploading', retries: number) {
    if (retries && transfer && 'result' in transfer) setRetrying(stage)
    else setTransfer({stage})
  }

  async function retrieve(receipt: Receipt, upload: Measurements, retries: number) {
    progress('loading', retries)
    const start = performance.now()
    try {
      const response = await request('/api/photos/' + receipt.id, {cache: 'no-store', signal: AbortSignal.timeout(60000)})
      if (!response.ok) throw new Error()
      const download = await response.blob()
      const retrievalMs = performance.now() - start
      const downloaded = await fingerprint(download)
      if (!matches(receipt.stored, downloaded)) {
        const result: Measurements = {...upload, retrievalMs, integrity: 'mismatch'}
        record({stage: 'changed', id: receipt.id, measurements: result, retries})
        setTransfer({stage: 'changed', receipt, result})
        return
      }
      const confirmation = await request('/api/photos/' + receipt.id + '/verify', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({prepared: receipt.prepared, downloaded}),
      })
      if (!confirmation.ok) throw new Error()
      signal.throwIfAborted()
      uploaded(receipt.id)
      const result: Measurements = {...upload, retrievalMs, integrity: 'verified'}
      record({stage: 'verified', id: receipt.id, measurements: result, retries})
      setTransfer({stage: 'verified', download, result})
    } catch {
      const retrievalMs = performance.now() - start
      const result: Measurements = {...upload, retrievalMs, integrity: 'unverified'}
      record({stage: 'downloadFailed', id: receipt.id, measurements: result, retries})
      setTransfer({stage: 'unavailable', receipt, result})
    } finally {
      setRetrying(undefined)
    }
  }

  async function upload(jpeg: Blob, preparation: Preparation, retries: number) {
    progress('uploading', retries)
    const {originalBytes, preparedBytes, compressionAttempts, compressionMs} = preparation
    let start = performance.now()
    try {
      const prepared = await fingerprint(jpeg)
      start = performance.now()
      const response = await request('/api/photos', {method: 'POST', body: jpeg, signal: AbortSignal.timeout(60000)})
      if (!response.ok) throw new Error()
      const receipt: Receipt = {...await response.json(), prepared}
      const uploadMs = performance.now() - start
      const result: Measurements = {
        originalBytes, preparedBytes, compressionAttempts, compressionMs, uploadMs,
        bytesPerSecond: uploadMs > 0 ? preparedBytes * 1000 / uploadMs : undefined,
        integrity: 'unverified',
      }
      if (!matches(prepared, receipt.stored)) {
        result.integrity = 'mismatch'
        record({stage: 'substituted', id: receipt.id, measurements: result, retries})
        setTransfer({stage: 'substituted', jpeg, result})
        return
      }
      await retrieve(receipt, result, retries)
    } catch {
      const uploadMs = performance.now() - start
      const result: Measurements = {
        originalBytes, preparedBytes, compressionAttempts, compressionMs, uploadMs, integrity: 'unverified',
      }
      record({stage: 'uploadFailed', measurements: result, retries})
      setTransfer({stage: 'failed', jpeg, result})
    } finally {
      setRetrying(undefined)
    }
  }

  async function prepare(file: File, retries = 0) {
    setTransfer({stage: 'preparing'})
    try {
      const {jpeg, compressionAttempts, compressionMs} = await prepareGalleryPhoto(file, signal)
      await upload(jpeg, {originalBytes: file.size, preparedBytes: jpeg.size, compressionAttempts, compressionMs}, retries)
    } catch (error) {
      record({stage: 'preparationFailed', retries})
      setTransfer(error instanceof DOMException && error.name === 'HeicDownloadError'
        ? {stage: 'decoder', file} : {stage: 'invalid'})
    }
  }

  return <section className={styles.transfer}>
    <h2>{words.title}</h2>
    <p>{es ? 'Elige una foto de prueba. Solo se enviará el JPEG preparado.'
      : 'Choose a disposable test photo. Only the prepared JPEG will be sent.'}</p>
    <PhotoInputs language={language} setFile={prepare} disabled={pending} />
    <div className={styles.progress}>
      {retrying && <div role="status">{words[retrying]}</div>}
      <div className={retrying ? styles.placeholder : undefined} aria-hidden={!!retrying}>
        <div role="status">{transfer && transfer.stage !== 'verified' && words[transfer.stage]}</div>
        {transfer?.stage === 'decoder' && <button onClick={() => prepare(transfer.file, 1)}>{words.retryPreparation}</button>}
        {(transfer?.stage === 'failed' || transfer?.stage === 'substituted') &&
          <button onClick={() => upload(transfer.jpeg, transfer.result, 1)}>{words.retry}</button>}
        {(transfer?.stage === 'changed' || transfer?.stage === 'unavailable') &&
          <button onClick={() => retrieve(transfer.receipt, transfer.result, 1)}>{es ? 'Reintentar descarga' : 'Retry download'}</button>}
      </div>
    </div>
    {transfer?.stage === 'verified' && <GalleryPhoto language={language} jpeg={transfer.download} />}
    {transfer && 'result' in transfer && <div className={retrying ? styles.skeleton : undefined} aria-hidden={!!retrying}>
      <TransferMeasurements language={language} result={transfer.result} />
    </div>}
  </section>
}
