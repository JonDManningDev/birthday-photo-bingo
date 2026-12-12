import {useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {QRCodeCanvas} from 'qrcode.react'
import {copy} from '../team-access/language'
import {readInvitation} from './api'
import {useHostRead, type HostView} from './useHostRead'
import styles from './ShareGame.module.css'

const invitationCopy = {
  en: {
    share: 'Share game', close: 'Close', loading: 'Opening invitation…',
    failed: 'Couldn’t open the invitation. Try again.',
    qr: 'QR code for the party link', copy: 'Copy link', copied: 'Link copied',
    copyFailed: 'Select the link above and copy it manually.',
    download: 'Download QR code', print: 'Print',
    scan: 'Scan the code or open the link to join your team.',
  },
  es: {
    share: 'Compartir juego', close: 'Cerrar', loading: 'Abriendo la invitación…',
    failed: 'No se pudo abrir la invitación. Vuelve a intentarlo.',
    qr: 'Código QR del enlace de la fiesta', copy: 'Copiar enlace', copied: 'Enlace copiado',
    copyFailed: 'Selecciona el enlace de arriba y cópialo manualmente.',
    download: 'Descargar código QR', print: 'Imprimir',
    scan: 'Escanea el código o abre el enlace para unirte a tu equipo.',
  },
}

export function ShareGame(view: HostView) {
  const words = invitationCopy[view.language]
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return <>
    <button onClick={() => { setOpen(true); dialog.current?.showModal() }}>{words.share}</button>
    {createPortal(<dialog className={styles.dialog} ref={dialog} aria-labelledby="share-game" onClose={() => setOpen(false)}>
      <header>
        <h2 id="share-game">{words.share}</h2>
        <button className="tertiary close-action" aria-label={words.close} onClick={() => dialog.current?.close()}>×</button>
      </header>
      {open && <Invitation {...view} />}
    </dialog>, document.body)}
  </>
}

function Invitation(view: HostView) {
  const words = invitationCopy[view.language]
  const {data, failed, retry} = useHostRead(view, readInvitation, false, undefined, false)
  const qr = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<'copied' | 'copyFailed'>()

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('copyFailed')
    }
  }

  function download() {
    if (!qr.current) return
    const link = document.createElement('a')
    link.download = 'photo-bingo.png'
    link.href = qr.current.toDataURL('image/png')
    link.click()
  }

  if (failed) return <>
    <p role="alert">{words.failed}</p>
    <button onClick={retry}>{copy[view.language].retry}</button>
  </>
  if (!data) return <p role="status" className={styles.loading}>{words.loading}</p>
  return <>
    <div className={styles.print}>
      <h2 lang="en">Photo Bingo</h2>
      <h2 lang="es">Bingo de fotos</h2>
    </div>
    <QRCodeCanvas ref={qr} aria-label={words.qr} value={data.url} marginSize={4} level="M"
      size={Math.ceil(1800 / window.devicePixelRatio)} style={{width: '100%', height: 'auto'}} />
    <p className={styles.url}>{data.url}</p>
    <div className={styles.print}>
      <p lang="en">{invitationCopy.en.scan}</p>
      <p lang="es">{invitationCopy.es.scan}</p>
    </div>
    <div className={styles.actions}>
      {status === 'copyFailed' && <p role="alert">{words.copyFailed}</p>}
      <button aria-live="polite" onClick={() => void copyLink(data.url)}>
        {status === 'copied' ? words.copied : words.copy}
      </button>
      <button onClick={download}>{words.download}</button>
      <button onClick={() => window.print()}>{words.print}</button>
    </div>
  </>
}
