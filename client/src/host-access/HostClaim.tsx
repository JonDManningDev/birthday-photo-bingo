import {useState, type FormEvent} from 'react'
import {TeamAccessError, type SessionContext} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {claimHost, signInHost} from './api'
import {hostCopy} from './language'
import styles from './HostControls.module.css'

type Props = {
  language: Language
  gameId: string
  joined: (session: SessionContext) => void
  back?: () => void
  restoreSession?: () => void
  refresh?: () => void
  closed?: 'host_claimed' | 'claim_closed' | undefined
}

export function HostClaim(props: Props & {back: () => void}) {
  return <HostSignIn {...props} />
}

export function HostSignIn({gameId, language, joined, back, restoreSession, refresh, closed}: Props) {
  const words = hostCopy[language]
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [failureCode, setError] = useState<'invalid_pin' | 'invalid_name' | 'name_taken' | 'host_claimed' | 'claim_closed'
    | 'session_changed' | 'too_many_guesses' | 'unavailable'>()

  const error = closed ?? failureCode
  const unavailable = error === 'host_claimed' || error === 'claim_closed'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || unavailable) return
    const displayName = name.trim()
    if (back && ([...displayName].length < 2 || [...displayName].length > 30)) return setError('invalid_name')
    setBusy(true)
    setError(undefined)
    try {
      joined(back ? await claimHost(gameId, displayName, pin) : await signInHost(gameId, pin))
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (['host_claimed', 'claim_closed', 'name_taken'].includes(code)) refresh?.()
      if (restoreSession && ['session_expired', 'session_required', 'host_team_required'].includes(code)) return restoreSession()
      setError(code === 'invalid_pin' || code === 'invalid_name' || code === 'name_taken' || code === 'host_claimed'
        || code === 'claim_closed' || code === 'session_changed' || code === 'too_many_guesses' ? code : 'unavailable')
      setBusy(false)
    }
  }

  return <form className={styles.panel} onSubmit={submit}>
    {back && <>
      <h2>{words.claim}</h2>
      <label htmlFor="host-name">{words.name}</label>
      <input id="host-name" autoComplete="off" required value={name} disabled={busy}
        onChange={event => { setName(event.target.value); setError(undefined) }} />
    </>}
    <label htmlFor="host-pin">{words.pin}</label>
    <input id="host-pin" type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{4}" maxLength={4}
      required value={pin} disabled={busy} onChange={event => { setPin(event.target.value); setError(undefined) }}
      onFocus={event => {
        const input = event.target
        if (input.value) requestAnimationFrame(() => {
          if (document.activeElement === input && input.selectionStart === input.selectionEnd) {
            input.setSelectionRange(input.value.length, input.value.length)
          }
        })
      }} />
    {error && <p role="alert">{error === 'unavailable' || error === 'too_many_guesses' ? copy[language][error] : words[error]}</p>}
    <button className={styles.primary} disabled={busy || unavailable || !/^[0-9]{4}$/.test(pin)}>
      {busy ? words.signingIn : words.signIn}
    </button>
    {back && <button type="button" disabled={busy} onClick={back}>{words.back}</button>}
  </form>
}
