import {useLayoutEffect, useRef, useState, type FormEvent} from 'react'
import {createPortal} from 'react-dom'
import {TeamAccessError, type Team} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {resetGuestPin, type HostScope} from './api'
import styles from './HostControls.module.css'

const resetCopy = {
  en: {
    reset: 'Reset team PIN', label: 'New 4-digit PIN', save: 'Save PIN', pending: 'Saving…',
    saved: 'PIN updated', close: 'Close',
  },
  es: {
    reset: 'Restablecer PIN del equipo', label: 'Nuevo PIN de 4 dígitos', save: 'Guardar PIN', pending: 'Guardando…',
    saved: 'PIN actualizado', close: 'Cerrar',
  },
}

type Props = {
  team: Team
  scope: HostScope
  language: Language
  handleAccessError: (error: unknown) => boolean
}

export function ResetTeamPin(props: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const action = resetCopy[props.language].reset
  const title = action + ' · ' + props.team.displayName
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return <>
    <button ref={trigger} className={styles.reset} aria-label={title} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{action}</button>
    {open && createPortal(<ResetDialog {...props} title={title} close={close} />, document.body)}
  </>
}

function ResetDialog({scope, team, language, handleAccessError, title, close}: Props & {title: string, close: () => void}) {
  const words = resetCopy[language]
  const dialog = useRef<HTMLDialogElement>(null)
  const write = useRef<AbortController>(undefined)
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState<'pending' | 'saved' | 'unavailable' | 'team_unavailable'>()
  const busy = status === 'pending'
  const saveLabel = busy ? words.pending : words.save
  const valid = /^[0-9]{4}$/.test(pin)
  useLayoutEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    return () => { write.current?.abort(); popup.close() }
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !valid) return
    const controller = new AbortController()
    write.current = controller
    setStatus('pending')
    try {
      await resetGuestPin(scope, team.id, pin, controller.signal)
      if (controller.signal.aborted) return
      setPin('')
      setStatus('saved')
    } catch (error) {
      if (controller.signal.aborted || handleAccessError(error)) return
      setStatus(error instanceof TeamAccessError && error.message === 'team_unavailable' ? 'team_unavailable' : 'unavailable')
    }
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="reset-team-pin"
    onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    <form className={styles.panel} onSubmit={submit}>
      <h2 id="reset-team-pin">{title}</h2>
      {status === 'saved' ? <p role="status">{words.saved}</p> : <>
        <label htmlFor="replacement-pin">{words.label}</label>
        <input id="replacement-pin" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4}"
          required disabled={busy || status === 'team_unavailable'} value={pin} onChange={event => { setPin(event.target.value); setStatus(undefined) }} />
        {(status === 'unavailable' || status === 'team_unavailable') && <p role="alert">{copy[language][status]}</p>}
        <button className={styles.primary} aria-label={saveLabel} data-saving={busy} disabled={busy || !valid || status === 'team_unavailable'}>
          <span role="status">{saveLabel}</span>
        </button>
      </>}
      <button type="button" className="tertiary" disabled={busy} onClick={close}>
        {status === 'saved' ? words.close : copy[language].cancel}
      </button>
    </form>
  </dialog>
}
