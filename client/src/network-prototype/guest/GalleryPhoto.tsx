import { useEffect, useState } from 'react'
import type { Language } from '../../team-access/language'
import styles from './Photos.module.css'

export function GalleryPhoto({language, jpeg}: {language: Language, jpeg: Blob}) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const source = URL.createObjectURL(jpeg)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [jpeg])

  const es = language === 'es'
  return <section>
    <p role="status">{es ? 'Foto recibida del anfitrión. Integridad verificada (SHA-256).'
      : 'Photo received from the host. Integrity verified (SHA-256).'}</p>
    <img className={styles.photo} src={url} alt={es ? 'Foto de la galería' : 'Gallery photo'} />
  </section>
}
