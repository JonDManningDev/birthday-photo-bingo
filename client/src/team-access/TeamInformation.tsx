import {useLayoutEffect, useRef, useState} from 'react'
import {revealGuestPin, TeamAccessError, type TeamSession} from './api'
import {copy as accessCopy, type Language} from './language'
import styles from './TeamInformation.module.css'

const copy = {
  en: {title: 'Team', close: 'Close', show: 'Show PIN', hide: 'Hide PIN', loading: 'Getting PIN…',
    legacy: 'This PIN isn’t available. Ask the host to reset your team PIN.'},
  es: {title: 'Equipo', close: 'Cerrar', show: 'Mostrar PIN', hide: 'Ocultar PIN', loading: 'Buscando el PIN…',
    legacy: 'El PIN no está disponible. Pide al anfitrión que restablezca el PIN del equipo.'},
}

type TeamProps = {session: TeamSession, language: Language, restoreSession: () => void}

export function TeamInformation(props: TeamProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const name = props.session.team.displayName
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return <>
    <button ref={trigger} title={name} aria-haspopup="dialog" onClick={() => setOpen(true)}>{name}</button>
    {open && <TeamDialog {...props} close={close} />}
  </>
}

function TeamDialog({close, ...props}: TeamProps & {close: () => void}) {
  const {session, language} = props
  const words = copy[language]
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    return () => popup.close()
  }, [])
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="team-title" onCancel={close}>
    <h2 id="team-title">{words.title}</h2>
    <p>{session.team.displayName}</p>
    {!session.team.isHostTeam && <GuestPin {...props} />}
    <button className="tertiary" onClick={() => { dialog.current?.close(); close() }}>{words.close}</button>
  </dialog>
}

function GuestPin({session, language, restoreSession}: TeamProps) {
  const words = copy[language]
  const [pin, setPin] = useState<string>()
  const [error, setError] = useState<'legacy' | 'unavailable'>()
  const pending = useRef<AbortController | null>(null)

  function hide() {
    pending.current?.abort()
    pending.current = null
    setPin(undefined)
  }

  useLayoutEffect(() => {
    const conceal = () => { if (document.visibilityState !== 'visible') hide() }
    document.addEventListener('visibilitychange', conceal)
    window.addEventListener('pagehide', hide)
    return () => {
      pending.current?.abort()
      document.removeEventListener('visibilitychange', conceal)
      window.removeEventListener('pagehide', hide)
    }
  }, [])

  async function show() {
    const controller = new AbortController()
    pending.current = controller
    setError(undefined)
    setPin('')
    try {
      const result = await revealGuestPin(session, controller.signal)
      if (!controller.signal.aborted) setPin(result.pin)
    } catch (failure) {
      if (controller.signal.aborted) return
      hide()
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (['session_required', 'session_expired', 'session_changed', 'forbidden'].includes(code)) return restoreSession()
      setError(code === 'pin_unavailable' ? 'legacy' : 'unavailable')
    }
  }
  return <div className={styles.guest}>
    <div role="status" className={styles.pin}>
      {pin === '' ? <span className={styles.loading}>{words.loading}</span> : pin ?? '••••'}
    </div>
    <button onClick={pin === undefined ? show : hide}>{pin === undefined ? words.show : words.hide}</button>
    {error && <p role="alert">{error === 'legacy' ? words.legacy : accessCopy[language].unavailable}</p>}
  </div>
}
