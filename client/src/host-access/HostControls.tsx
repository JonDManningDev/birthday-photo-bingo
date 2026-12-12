import {RequestButton, RequestError} from '../RequestControls'
import {useState} from 'react'
import {TeamAccessError, type TeamSession, type HostAccess} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {signOutHost} from './api'
import {HostSignIn} from './HostClaim'
import {hostCopy} from './language'
import styles from './HostControls.module.css'

export interface HostState {
  access: HostAccess
  setAccess: (access: HostAccess) => void
}

interface Props {
  session: TeamSession
  language: Language
  host: HostState
  restoreSession: () => void
}

export function HostControls({session, language, host, restoreSession}: Props) {
  const words = hostCopy[language]
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function signOut() {
    setBusy(true)
    setFailed(false)
    try {
      const response = await signOutHost(session.game.id)
      if (response.sessionId !== session.sessionId) return restoreSession()
      host.setAccess(null)
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (code === 'host_access_required') return host.setAccess(null)
      if (code === 'session_expired' || code === 'session_required') return restoreSession()
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (!host.access) return <HostSignIn mode="sign-in" gameId={session.game.id} language={language} restoreSession={restoreSession}
    joined={result => result.sessionId === session.sessionId ? host.setAccess(result.hostAccess) : restoreSession()} />

  return <section className={styles.panel}>
    <p>{words.signedIn}</p>
    <RequestError reserve={copy[language].unavailable} message={failed ? copy[language].unavailable : undefined} />
    <RequestButton busy={busy} onClick={signOut} label={words.signOut} progress={words.signingOut} />
  </section>
}
