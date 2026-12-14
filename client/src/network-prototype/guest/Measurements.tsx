import type { Language } from '../../team-access/language'

export type Measurements = {
  originalBytes: number
  preparedBytes: number
  compressionAttempts: number
  compressionMs: number
  uploadMs: number
  bytesPerSecond?: number | undefined
  retrievalMs?: number
  integrity: 'verified' | 'mismatch' | 'unverified'
}

export function TransferMeasurements({language, result}: {language: Language, result: Measurements}) {
  const es = language === 'es'
  const unavailable = es ? 'No disponible' : 'Unavailable'
  const integrity = {
    verified: es ? 'Verificada' : 'Verified',
    mismatch: es ? 'No coincide' : 'Mismatch',
    unverified: es ? 'Sin verificar' : 'Unverified',
  }
  return <dl aria-label={es ? 'Mediciones de transferencia' : 'Transfer measurements'}>
    <dt>Original</dt><dd>{result.originalBytes} bytes</dd>
    <dt>{es ? 'JPEG preparado' : 'Prepared JPEG'}</dt><dd>{result.preparedBytes} bytes</dd>
    <dt>{es ? 'Intentos de compresión' : 'Compression attempts'}</dt><dd>{result.compressionAttempts}</dd>
    <dt>{es ? 'Preparación' : 'Preparation'}</dt><dd>{result.compressionMs.toFixed(1)} ms</dd>
    <dt>{es ? 'Subida' : 'Upload'}</dt><dd>{result.uploadMs.toFixed(1)} ms</dd>
    <dt>{es ? 'Velocidad de subida' : 'Upload throughput'}</dt>
    <dd>{result.bytesPerSecond === undefined ? unavailable : Math.round(result.bytesPerSecond) + ' B/s'}</dd>
    <dt>{es ? 'Descarga' : 'Download'}</dt>
    <dd>{result.retrievalMs === undefined ? unavailable : result.retrievalMs.toFixed(1) + ' ms'}</dd>
    <dt>{es ? 'Integridad' : 'Integrity'}</dt><dd>{integrity[result.integrity]}</dd>
  </dl>
}
