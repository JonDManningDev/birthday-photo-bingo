import { useEffect, useState } from 'react'
import styles from '../trial.module.css'

type Access = {state: 'readable', address: string} | {
  state: 'unavailable' | 'unexpected' | 'expired' | 'no-expiry' | 'unauthorized' | 'unreadable' | 'missing'
}

export function CloudflareAccess({spanish}: {spanish: boolean}) {
  const [access, setAccess] = useState<Access>()
  useEffect(() => {
    if (access) return
    const controller = new AbortController()
    async function check() {
      try {
        const response = await fetch('/api/cloudflare/check', {method: 'POST', signal: controller.signal})
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) setAccess(result)
      } catch {
        if (!controller.signal.aborted) setAccess({state: 'unavailable'})
      }
    }
    void check()
    return () => controller.abort()
  }, [access])
  const text = (en: string, es: string) => spanish ? es : en
  const messages = {
    readable: text('Record readable · ' + (access?.state === 'readable' ? access.address : '—') + '. Write permission unverified.',
      'Registro accesible · ' + (access?.state === 'readable' ? access.address : '—') + '. Permiso de edición sin verificar.'),
    missing: text('No token saved. Run setup on this computer.', 'Falta el token. Configúralo en este equipo.'),
    unreadable: text('Cannot read the token. Use the original Windows account or repeat setup.',
      'No se puede leer el token. Usa la cuenta original de Windows o repite la configuración.'),
    expired: text('Token expired. Set up a new token.', 'Token vencido. Configura otro token.'),
    'no-expiry': text('Set a short expiry on the token.', 'Configura un vencimiento próximo para el token.'),
    unauthorized: text('Access denied. Check the token and zone permissions.',
      'Acceso denegado. Revisa el token y los permisos de la zona.'),
    unexpected: text('Unexpected record. Check the name, DNS-only A record and 60-second TTL.',
      'Registro inesperado. Revisa el nombre, el registro A de solo DNS y el TTL de 60 segundos.'),
    unavailable: text('Check your internet connection and try again.', 'Revisa tu conexión a internet y vuelve a intentarlo.'),
  }
  return <section>
    <h2>{text('Cloudflare access', 'Acceso a Cloudflare')}</h2>
    <button aria-disabled={!access} onClick={() => setAccess(undefined)}>
      {text('Check access', 'Comprobar acceso')}
    </button>
    <div className={styles.guestStatus} role="status">
      <div hidden={!!access}>{text('Checking access…', 'Comprobando acceso…')}
        <div aria-hidden="true" className={styles.skeleton} style={{height: '2lh'}} /></div>
      {Object.entries(messages).map(([key, message]) =>
        <div key={key} hidden={access?.state !== key}>{message}</div>)}
    </div>
    <small>{text('Setup command', 'Comando de configuración')} · <code>npm run prototype:cloudflare</code></small>
  </section>
}
