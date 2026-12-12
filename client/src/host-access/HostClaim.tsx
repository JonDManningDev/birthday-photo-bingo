import {RequestButton, RequestError} from '../RequestControls'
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
} & ({
  mode: 'claim'
  back: () => void
  refresh: () => void
  closed: 'host_claimed' | 'claim_closed' | undefined
} | {
  mode: 'sign-in'
  restoreSession: () => void
})

export function HostSignIn(props: Props) {
  const {gameId, language, joined} = props
  const claim = props.mode === 'claim'
  const words = hostCopy[language]
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [failureCode, setError] = useState<'invalid_pin' | 'invalid_name' | 'name_taken' | 'host_claimed' | 'claim_closed'
    | 'session_changed' | 'too_many_guesses' | 'unavailable'>()

  const error = (claim && props.closed) || failureCode
  const unavailable = error === 'host_claimed' || error === 'claim_closed'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || unavailable) return
    const displayName = name.trim()
    if (claim && ([...displayName].length < 2 || [...displayName].length > 30)) return setError('invalid_name')
    setBusy(true)
    setError(undefined)
    try {
      joined(claim ? await claimHost(gameId, displayName, pin) : await signInHost(gameId, pin))
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (claim && ['host_claimed', 'claim_closed', 'name_taken'].includes(code)) props.refresh()
      if (!claim && ['session_expired', 'session_required', 'host_team_required'].includes(code)) return props.restoreSession()
      setError(code === 'invalid_pin' || code === 'invalid_name' || code === 'name_taken' || code === 'host_claimed'
        || code === 'claim_closed' || code === 'session_changed' || code === 'too_many_guesses' ? code : 'unavailable')
      setBusy(false)
    }
  }

  return <form className={styles.panel} onSubmit={submit}>
    {claim && <>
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
    <RequestError reserve={claim ? words.host_claimed : copy[language].unavailable}
      message={error && (error === 'unavailable' || error === 'too_many_guesses' ? copy[language][error] : words[error])} />
    <RequestButton className={styles.primary} busy={busy} disabled={unavailable || !/^[0-9]{4}$/.test(pin)}
      label={words.signIn} progress={words.signingIn} />
    {claim && <button type="button" disabled={busy} onClick={props.back}>{words.back}</button>}
  </form>
}
