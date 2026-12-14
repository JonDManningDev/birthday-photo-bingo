import { useState } from 'react'
import type { Language } from '../../team-access/language'
import styles from './Photos.module.css'

export function GalleryPhoto({language, id}: {language: Language, id: string}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const es = language === 'es'
  const status = {
    loading: es ? 'Foto subida. Descargando…' : 'Photo uploaded. Downloading…',
    ready: es ? 'Foto recibida del anfitrión' : 'Photo received from the host',
    failed: es ? 'Foto subida. Falló la descarga.' : 'Photo uploaded. Download failed.',
  }
  return <section>
    <p role="status">{status[state]}</p>
    {state === 'failed'
      ? <button onClick={() => setState('loading')}>{es ? 'Reintentar descarga' : 'Retry download'}</button>
      : <img className={styles.photo} src={'/api/photos/' + id} alt={es ? 'Foto de la galería' : 'Gallery photo'}
          onLoad={() => setState('ready')} onError={() => setState('failed')} />}
  </section>
}
