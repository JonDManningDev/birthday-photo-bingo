import {useState, type FormEvent} from 'react'
import {TeamAccessError, type TeamSession, type HostAccess} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {changePassword, recoverPassword, signInHost, signOutHost} from './api'
import {hostCopy} from './language'
import styles from './HostControls.module.css'

export interface HostState {
  renewing: boolean
  setRenewing: (renewing: boolean) => void
  access: HostAccess
  setAccess: (access: HostAccess) => void
}

interface Props {
  session: TeamSession
  language: Language
  host: HostState
  restoreSession: () => void
}

export function HostControls(props: Props) {
  const [changedFor, setChangedFor] = useState<string>()
  return <>
    {changedFor && changedFor === props.host.access?.hostSessionId && <p role="status">{hostCopy[props.language].changed}</p>}
    <HostForm key={props.host.access?.hostSessionId ?? 'sign-in'} {...props} onChanged={setChangedFor} />
  </>
}

function HostForm({session, language, host, restoreSession, onChanged}: Props & {onChanged: (hostSessionId: string) => void}) {
  const [recovered, setRecovered] = useState(false)
  const [editing, setEditing] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const recovering = editing && !host.access
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'invalid_password' | 'invalid_recovery_code' | 'mismatch' | 'too_many_guesses' | 'unavailable'>()
  const words = hostCopy[language]
  const message = error && <p role="alert">{error === 'unavailable' || error === 'too_many_guesses' ? copy[language][error] : words[error]}</p>

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (editing && newPassword !== repeat) return setError('mismatch')
    if (editing && host.access) host.setRenewing(true)
    setBusy(true)
    setError(undefined)
    try {
      const game = session.game.id
      let result
      if (recovering) result = await recoverPassword(game, password, newPassword)
      else if (editing) result = await changePassword(game, password, newPassword)
      else if (host.access) result = await signOutHost(game)
      else result = await signInHost(game, password)
      if (result.sessionId !== session.sessionId) return restoreSession()
      if (editing && result.hostAccess) onChanged(result.hostAccess.hostSessionId)
      clearForm()
      setRecovered(recovering)
      host.setAccess(result.hostAccess)
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (code === 'host_access_required') return host.setAccess(null)
      if (['session_expired', 'session_required', 'host_team_required'].includes(code)) return restoreSession()
      setError(code === 'invalid_password' || code === 'invalid_recovery_code' || code === 'too_many_guesses' ? code : 'unavailable')
      setBusy(false)
    } finally {
      if (editing && host.access) host.setRenewing(false)
    }
  }

  function clearForm(edit = false) {
    setEditing(edit)
    setRecovered(false)
    setPassword('')
    setNewPassword('')
    setRepeat('')
    setError(undefined)
    setBusy(false)
  }

  if (host.access && !editing) return <section className={styles.panel}>
    <p>{words.signedIn}</p>
    {message}
    <button disabled={busy || host.renewing} onClick={() => clearForm(true)}>{words.change}</button>
    <button disabled={busy || host.renewing} onClick={submit}>{busy ? words.signingOut : words.signOut}</button>
  </section>

  return <form className={styles.panel} onSubmit={submit} onFocus={event => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || input.type !== 'password' || !input.value) return
    // Let a tap finish placing the caret first. Later taps on the focused input stay native.
    requestAnimationFrame(() => {
      if (document.activeElement === input && input.selectionStart === input.selectionEnd) {
        input.setSelectionRange(input.value.length, input.value.length)
      }
    })
  }}>
    {recovered && <p role="status">{words.recovered}</p>}
    {editing && <p>{recovering ? words.recoveryNotice : words.changeNotice}</p>}
    <label htmlFor="host-password">{recovering ? words.code : editing ? words.currentPassword : words.password}</label>
    <input id="host-password" type="password" autoComplete={recovering ? 'off' : 'current-password'}
      maxLength={recovering ? 32 : 256} required
      value={password} disabled={busy} onChange={event => { setPassword(event.target.value); setError(undefined) }} />
    {editing && <>
      <label htmlFor="new-password">{words.newPassword}</label>
      <input id="new-password" type="password" autoComplete="new-password" maxLength={256} required
        value={newPassword} disabled={busy} onChange={event => { setNewPassword(event.target.value); setError(undefined) }} />
      <label htmlFor="repeat-password">{words.repeatPassword}</label>
      <input id="repeat-password" type="password" autoComplete="new-password" maxLength={256} required
        value={repeat} disabled={busy} onChange={event => { setRepeat(event.target.value); setError(undefined) }} />
    </>}
    {message}
    <button className={styles.primary} disabled={busy || !password || (editing && (!newPassword.trim() || !repeat))}>
      {editing ? (busy ? words.saving : words.save) : (busy ? words.signingIn : words.signIn)}
    </button>
    <button type="button" disabled={busy} onClick={() => clearForm(!editing)}>{editing ? words.cancel : words.recover}</button>
  </form>
}
