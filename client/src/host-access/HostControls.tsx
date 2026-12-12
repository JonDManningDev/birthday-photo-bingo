import {useState, type FormEvent} from 'react'
import {TeamAccessError, type TeamSession, type HostAccess} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {signInHost, signOutHost} from './api'
import {hostCopy} from './language'
import styles from './HostControls.module.css'

export interface HostState {
  access: HostAccess
  setAccess: (access: HostAccess) => void
}

export function HostControls({session, language, host, restoreSession}: {
  session: TeamSession, language: Language, host: HostState, restoreSession: () => void,
}) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'invalid_password' | 'too_many_guesses' | 'unavailable'>()
  const words = hostCopy[language]
  const message = error && <p role="alert">{error === 'invalid_password' ? words[error] : copy[language][error]}</p>

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      const result = host.access ? await signOutHost(session.game.id) : await signInHost(session.game.id, password)
      if (result.sessionId !== session.sessionId) return restoreSession()
      host.setAccess(result.hostAccess)
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (code === 'host_access_required') return host.setAccess(null)
      if (['session_expired', 'session_required', 'host_team_required'].includes(code)) return restoreSession()
      setError(code === 'invalid_password' || code === 'too_many_guesses' ? code : 'unavailable')
      setBusy(false)
    }
  }

  if (host.access) return <section className={styles.panel}>
    <p>{words.signedIn}</p>
    {message}
    <button disabled={busy} onClick={submit}>{busy ? words.signingOut : words.signOut}</button>
  </section>

  return <form className={styles.panel} onSubmit={submit}>
    <label htmlFor="host-password">{words.password}</label>
    <input id="host-password" type="password" autoComplete="current-password" maxLength={256} required
      value={password} disabled={busy} onChange={event => { setPassword(event.target.value); setError(undefined) }} />
    {message}
    <button className={styles.primary} disabled={busy || !password}>{busy ? words.signingIn : words.signIn}</button>
  </form>
}
