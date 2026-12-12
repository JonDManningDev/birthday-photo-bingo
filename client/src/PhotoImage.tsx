import { useEffect, useRef, useState } from 'react'
import { copy, type Language } from './team-access/language'

const unavailable = {en: 'The preview could not be loaded.', es: 'No se pudo cargar la vista previa.'}

export function PhotoImage({path, language, alt, restoreSession, denied, renderImage}: {
  path: string, language: Language, alt: string, restoreSession: () => void,
  denied?: () => void, renderImage?: (image: React.ReactElement) => React.ReactElement,
}) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [request, setRequest] = useState(0)
  const renewed = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', signal: controller.signal})
        if (controller.signal.aborted) return
        if (response.status === 401) return restoreSession()
        if (response.status === 403) return (denied ?? restoreSession)()
        if (!response.ok) throw new Error('Photo unavailable')
        const grant = await response.json()
        if (!controller.signal.aborted) setUrl(grant.url)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void read()
    return () => controller.abort()
  }, [path, request, restoreSession, denied])
  function retry() {
    setFailed(false)
    setUrl('')
    setRequest(value => value + 1)
  }
  if (failed) return <div role="alert"><p>{unavailable[language]}</p>
    <button onClick={() => { renewed.current = false; retry() }}>{copy[language].retry}</button></div>
  if (!url) return <p role="status">{copy[language].loading}</p>
  const image = <img src={url} alt={alt} referrerPolicy="no-referrer" onError={() => {
    if (renewed.current) setFailed(true)
    else {renewed.current = true; retry()}
  }} />
  return renderImage ? renderImage(image) : image
}
