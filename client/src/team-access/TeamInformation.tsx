import {useLayoutEffect, useRef, useState} from 'react'
import {leaveTeam, previewDeparture, revealGuestPin, TeamAccessError, type TeamSession} from './api'
import {copy as accessCopy, type Language} from './language'
import styles from './TeamInformation.module.css'

const copy = {
  en: {title: 'Team', close: 'Close', show: 'Show PIN', hide: 'Hide PIN', loading: 'Getting PIN…',
    leave: 'Leave team', confirm: 'Leave on this device', remove: 'Leave and delete team',
    device: (name: string) => `Leave ${name} on this device? Your team will stay in the game.`,
    last: (name: string) => `You’re the last member. Leaving will delete ${name}.`,
    host: 'Sign in as host will be available again. Your game settings and challenges will stay the same.',
    checking: 'Checking your team…', leaving: 'Leaving…',
    changed: 'The game or team changed. Review your choice again.',
    legacy: 'This PIN isn’t available. Ask the host to reset your team PIN.'},
  es: {title: 'Equipo', close: 'Cerrar', show: 'Mostrar PIN', hide: 'Ocultar PIN', loading: 'Buscando el PIN…',
    leave: 'Salir del equipo', confirm: 'Salir en este dispositivo', remove: 'Salir y eliminar el equipo',
    device: (name: string) => `¿Quieres salir de ${name} en este dispositivo? Tu equipo seguirá en el juego.`,
    last: (name: string) => `Eres la última persona del equipo. Si sales, se eliminará el equipo ${name}.`,
    host: 'La opción Iniciar sesión como anfitrión volverá a estar disponible. Se conservarán los ajustes y los retos.',
    checking: 'Consultando tu equipo…', leaving: 'Saliendo…',
    changed: 'El juego o el equipo cambió. Revisa tu decisión de nuevo.',
    legacy: 'El PIN no está disponible. Pide al anfitrión que restablezca el PIN del equipo.'},
}

type TeamProps = {session: TeamSession, language: Language, restoreSession: () => void, leftTeam: () => void}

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
  const [leaving, setLeaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  useLayoutEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    return () => popup.close()
  }, [])
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="team-title"
    onCancel={event => submitting ? event.preventDefault() : close()}>
    <h2 id="team-title">{words.title}</h2>
    {leaving ? <ConfirmLeave {...props} submitting={submitting} setSubmitting={setSubmitting} cancel={() => setLeaving(false)} /> : <>
      <p>{session.team.displayName}</p>
      {!session.team.isHostTeam && <GuestPin {...props} />}
      <button onClick={() => setLeaving(true)}>{words.leave}</button>
      <button className="tertiary" onClick={() => { dialog.current?.close(); close() }}>{words.close}</button>
    </>}
  </dialog>
}

function ConfirmLeave({session, language, restoreSession, leftTeam, cancel, submitting, setSubmitting}: TeamProps & {
  cancel: () => void, submitting: boolean, setSubmitting: (value: boolean) => void,
}) {
  const words = copy[language]
  const [deleteTeam, setDeleteTeam] = useState<boolean>()
  const [failed, setFailed] = useState(false)
  const [review, setReview] = useState(0)
  const pending = useRef<AbortController>(undefined)
  const initial = useRef(session)
  useLayoutEffect(() => {
    const controller = new AbortController()
    pending.current = controller
    previewDeparture(initial.current, controller.signal).then(result => {
      if (!controller.signal.aborted) setDeleteTeam(result.deleteTeam)
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof TeamAccessError && error.message.startsWith('session_')) return restoreSession()
      setFailed(true)
    })
    return () => controller.abort()
  }, [review, restoreSession])

  async function confirm() {
    if (deleteTeam === undefined || submitting) return
    const {signal} = pending.current!
    setSubmitting(true)
    try {
      await leaveTeam(session, deleteTeam, signal)
      if (!signal.aborted) leftTeam()
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof TeamAccessError && error.message === 'confirmation_changed') {
        setSubmitting(false)
        setDeleteTeam(undefined)
        setReview(value => value + 1)
      } else restoreSession()
    }
  }
  return <>
    {review > 0 && !failed && <p role="alert">{words.changed}</p>}
    {failed ? <p role="alert">{accessCopy[language].unavailable}</p>
      : deleteTeam === undefined ? <p className={styles.loading} role="status">{words.checking}</p>
        : <>
          <p>{deleteTeam ? words.last(session.team.displayName) : words.device(session.team.displayName)}</p>
          {deleteTeam && session.team.isHostTeam && <p>{words.host}</p>}
          <button disabled={submitting} onClick={confirm}>{submitting ? words.leaving : deleteTeam ? words.remove : words.confirm}</button>
        </>}
    <button className="tertiary" autoFocus disabled={submitting} onClick={cancel}>{accessCopy[language].cancel}</button>
  </>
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
