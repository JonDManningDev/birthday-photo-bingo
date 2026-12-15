import type { Move } from './PartyDns'
import { useState } from 'react'
import { TransferMeasurements, type Measurements } from '../guest/Measurements'
import styles from './Results.module.css'

type Timing = number | 'unavailable' | 'cached-or-reused'
type Connection = {
  stage: 'connection'
  device: string
  browser: string
  network: 'loopback' | 'host' | 'lan'
  dns: Timing
  connect: Timing
  exchangeMs: number
}

export type Result = {move: number, number: number, retries: number, photo?: number} & (Connection | {
  stage: 'preparationFailed' | 'uploadFailed' | 'substituted' | 'downloadFailed' | 'changed'
    | 'verified' | 'thumbnailFailed' | 'displayed' | 'galleryFailed' | 'galleryRecovered'
  measurements?: Measurements
})

function ConnectionDetails({row, spanish}: {row: Connection, spanish: boolean}) {
  const text = (en: string, es: string) => spanish ? es : en
  const timing = (value: Timing) => typeof value === 'number' ? value.toFixed(1) + ' ms'
    : value === 'cached-or-reused' ? text('Cached or reused', 'En caché o reutilizado') : text('Unavailable', 'No disponible')
  return <>
    <p>{spanish && row.device === 'Desktop' ? 'Computadora' : row.device} · {row.browser}</p>
    <p>{row.network === 'lan' ? 'LAN' : row.network === 'loopback' ? text('Loopback', 'Equipo local')
      : text('Host computer', 'Computadora del anfitrión')} · {row.network === 'lan'
        ? text('Remote guest', 'Invitado remoto') : text('Test only', 'Solo prueba')}</p>
    <dl>
      <dt>DNS</dt><dd>{timing(row.dns)}</dd>
      <dt>TCP + TLS</dt><dd>{timing(row.connect)}</dd>
      <dt>{text('Run check', 'Comprobación de la prueba')}</dt><dd>{timing(row.exchangeMs)}</dd>
    </dl>
  </>
}

function failed(row: Result) {
  return row.stage !== 'connection' && row.stage !== 'verified' && row.stage !== 'displayed' && row.stage !== 'galleryRecovered'
}

type Setup = {
  settings: string
  address?: string
  dns?: string
  certificate?: string
  listener?: string
  results?: Result[]
  moves: Move[]
}

export function Results({status, spanish}: {status: Setup, spanish: boolean}) {
  const {settings, dns, certificate, listener, results = []} = status
  const loopback = status.address?.startsWith('127.')
  const [observation, setTrust] = useState('unconfirmed')
  const trust = loopback ? 'test-only' : observation
  const text = (en: string, es: string) => spanish ? es : en
  const labels = {
    connection: text('Connection', 'Conexión'),
    preparationFailed: text('Preparation failed', 'Falló la preparación'),
    uploadFailed: text('Upload failed', 'Falló la subida'),
    substituted: text('Stored JPEG mismatch', 'El JPEG guardado no coincide'),
    downloadFailed: text('Download failed', 'Falló la descarga'),
    changed: text('Downloaded JPEG mismatch', 'El JPEG descargado no coincide'),
    verified: text('Integrity verified', 'Integridad verificada'),
    thumbnailFailed: text('Thumbnail failed', 'Falló la miniatura'),
    displayed: text('Thumbnail displayed', 'Miniatura visible'),
    galleryFailed: text('Gallery failed', 'Falló la galería'),
    galleryRecovered: text('Gallery recovered', 'Galería recuperada'),
  }
  const retries = results.reduce((total, row) => total + row.retries, 0)
  const failures = results.filter(failed).length + results.reduce((total, row) =>
    row.stage === 'connection' ? total + row.retries : total, 0)
  const verified = results.filter(row => row.stage === 'verified').length

  function save() {
    const evidence = {
      savedAt: new Date().toISOString(), settings, dns, certificate, listener, trust,
      verified, failures, retries, results, moves: status.moves.map(move => ({...move, rating: 'repeat'})),
    }
    const file = new Blob([JSON.stringify(evidence, null, 2)], {type: 'application/json'})
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'network-trial.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return <section aria-labelledby="results" className={styles.results}>
    <h2 id="results">{text('Trial results', 'Resultados de la prueba')}</h2>
    <div aria-live="polite" className={styles.totals}>
      <span>{text('Verified photos', 'Fotos verificadas')} · {verified}</span>
      <span>{text('Failures', 'Fallos')} · {failures}</span>
      <span>{text('Retries', 'Reintentos')} · {retries}</span>
    </div>
    {status.moves.map(move => <section key={move.order}>
      <h3>{text('Network', 'Red')} {move.alias} · {move.order}</h3>
      <dl>
        {[
          [text('Listener startup', 'Inicio de HTTPS'), move.listenerMs],
          [text('Manual DNS save', 'Guardado manual de DNS'), move.manualSaveMs],
          [text('All authorities', 'Todos los servidores autoritativos'), move.authoritativeMs],
          [text('Host lookup', 'Consulta del equipo'), move.hostMs],
          [text('Returning browser', 'Navegador que regresa'), move.returningMs],
          [text('Fresh browser', 'Navegador nuevo'), move.freshMs],
        ].map(([label, value]) => <div key={label}>
          <dt>{label}</dt><dd>{typeof value === 'number' ? Math.ceil(value) + ' ms' : text('Unmeasured', 'Sin medición')}</dd>
        </div>)}
      </dl>
    </section>)}
    <div className={styles.actions}>
      <label>{text('Browser trust observed by host', 'Confianza del navegador observada por el anfitrión')}
        <select disabled={loopback} value={trust} onChange={event => setTrust(event.target.value)}>
          <option value="unconfirmed">{text('Unconfirmed', 'Sin confirmar')}</option>
          <option value="test-only">{text('Test trust only', 'Solo para pruebas')}</option>
          <option value="warning">{text('Certificate warning', 'Advertencia de certificado')}</option>
          {results.some(row => row.stage === 'connection' && row.network === 'lan') &&
            <option value="ordinary">{text('No warning or special setup', 'Sin advertencia ni configuración especial')}</option>}
        </select>
      </label>
      <button onClick={save}>{text('Save results', 'Guardar resultados')}</button>
    </div>
    {listener === 'ready' && !results.length && <p>{text('Waiting for guest reports…', 'Esperando resultados de invitados…')}</p>}
    {results.map((row, index) => <details key={index} open={row.stage === 'connection'} data-failed={failed(row)}>
      <summary>
        <strong>{labels[row.stage]}</strong>
        <span>{text('Device', 'Dispositivo')} {row.number}
          {' · ' + text('Network', 'Red') + ' ' + row.move}
          {row.photo && ' · ' + text('Photo', 'Foto') + ' ' + row.photo}
          {row.retries > 0 && ' · ' + text('Retry', 'Reintento') + ' × ' + row.retries}
        </span>
      </summary>
      {row.stage === 'connection' ? <ConnectionDetails row={row} spanish={spanish} />
        : row.measurements ? <TransferMeasurements language={spanish ? 'es' : 'en'} result={row.measurements} />
          : <p>{row.stage === 'preparationFailed' ? text('No JPEG sent.', 'No se envió ningún JPEG.')
            : row.stage === 'galleryFailed' || row.stage === 'galleryRecovered'
              ? text('Loading the photo list.', 'Carga de la lista de fotos.')
              : text('Separate thumbnail check.', 'Comprobación independiente de la miniatura.')}</p>}
    </details>)}
  </section>
}
