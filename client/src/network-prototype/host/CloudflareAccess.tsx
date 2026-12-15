import { useEffect, useState } from 'react'
import styles from '../trial.module.css'

type Access = {state: 'readable', review: string | null} | {
  state: 'unavailable' | 'unexpected' | 'expired' | 'no-expiry' | 'unauthorized' | 'unreadable' | 'missing'
}

export function CloudflareAccess({spanish, destination, selection, disabled}: {
  spanish: boolean, destination: string | undefined, selection: string | undefined, disabled: boolean
}) {
  const [access, setAccess] = useState<Access>()
  const [lastRead, setLastRead] = useState<{address: string, restore?: boolean}>()
  const [outcome, setOutcome] = useState<'pending' | 'applied' | 'unknown' | 'unchanged' | 'conflict' | 'blocked'>()
  const [denied, setDenied] = useState(false)
  const [restoring, setRestoring] = useState(false)
  useEffect(() => {
    if (access) return
    const controller = new AbortController()
    async function check() {
      try {
        const response = await fetch('/api/cloudflare/check', {method: 'POST', signal: controller.signal})
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (controller.signal.aborted) return
        if (result.state === 'readable') setLastRead({address: result.address, restore: result.restore})
        setAccess({state: result.state, review: response.headers.get('x-dns-review')})
      } catch {
        if (!controller.signal.aborted) setAccess({state: 'unavailable'})
      }
    }
    void check()
    return () => controller.abort()
  }, [access])
  const text = (en: string, es: string) => spanish ? es : en
  const review = access?.state === 'readable' && !disabled && !outcome && access.review
  async function update(kind: 'update' | 'restore') {
    if (!review || !selection) return
    setRestoring(kind === 'restore')
    setOutcome('pending')
    setDenied(false)
    try {
      const response = await fetch('/api/cloudflare/' + kind, {
        method: 'POST', headers: {'x-dns-review': review, 'x-network-selection': selection},
      })
      const result = await response.json()
      setDenied(result.reply === 'denied')
      setOutcome(response.ok ? result.outcome : response.status === 409 ? 'blocked' : 'unknown')
    } catch {
      setOutcome('unknown')
    }
  }
  const messages = {
    readable: text('Record readable · ' + (lastRead?.address ?? '—') + '. Write permission unverified.',
      'Registro accesible · ' + (lastRead?.address ?? '—') + '. Permiso de edición sin verificar.'),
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
    <button aria-disabled={!access || outcome === 'pending'} onClick={() => {
      if (outcome !== 'pending') { setOutcome(undefined); setAccess(undefined) }
    }}>
      {text('Check access', 'Comprobar acceso')}
    </button>
    <div className={styles.guestStatus} role="status">
      <div hidden={!!access}>{text('Checking access…', 'Comprobando acceso…')}
        <div aria-hidden="true" className={styles.skeleton} style={{height: '2lh'}} /></div>
      {Object.entries(messages).map(([key, message]) =>
        <div key={key} hidden={access?.state !== key || outcome === 'applied'}>{message}</div>)}
      <div hidden={outcome !== 'applied'}>{text('Verified address', 'Dirección verificada')} · {destination}</div>
    </div>
    <p>{text('Last read · DNS only · A · TTL 60 s', 'Última consulta · Solo DNS · A · TTL 60 s')} · {lastRead?.address ?? '—'} → {destination ?? '—'}</p>
    <button aria-disabled={!review} onClick={() => update('update')}>
      {text('Update DNS and measure', 'Actualizar DNS y medir')}
    </button>
    {lastRead?.restore && <div>
      <p>{text('Restore the last verified address without timing?', '¿Restaurar la última dirección verificada sin medir?')}</p>
      <button aria-disabled={!review} onClick={() => update('restore')}>
        {text('Confirm DNS restoration', 'Confirmar restauración de DNS')}
      </button>
    </div>}
    <p role="status" style={{minHeight: '3lh'}}>
      {denied && outcome && text('Edit denied. ', 'Edición denegada. ')}
      {outcome === 'pending' && text('Verifying DNS update…', 'Verificando actualización de DNS…')}
      {outcome === 'applied' && (restoring ? text('Restoration verified.', 'Restauración verificada.')
        : text('DNS update verified.', 'Actualización de DNS verificada.'))}
      {outcome === 'unchanged' && text('DNS unchanged. Check access.', 'DNS sin cambios. Comprueba el acceso.')}
      {outcome === 'conflict' && text('Record changed. Review Cloudflare.', 'Cambió el registro. Revisa Cloudflare.')}
      {outcome === 'blocked' && text('Update blocked. Review the network and check access again.',
        'Actualización bloqueada. Revisa la red y comprueba el acceso de nuevo.')}
      {outcome === 'unknown' && text('Unknown result. Check access.', 'Resultado desconocido. Comprueba el acceso.')}
      {!outcome && access?.state === 'readable' && lastRead?.address === destination
        && text('Address unchanged. No timing needed.', 'Dirección sin cambios. Sin medición.')}
    </p>
    <small>{text('Setup command', 'Comando de configuración')} · <code>npm run prototype:cloudflare</code></small>
  </section>
}
