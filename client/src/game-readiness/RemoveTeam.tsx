import {RequestButton, RequestError} from '../RequestControls'
import {useLayoutEffect, useRef, useState} from 'react'
import type {HostScope} from '../host-access/api'
import {TeamAccessError, type Team} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {removeGuestTeam} from './api'
import styles from './GameReadiness.module.css'

const labels = {
  en: {remove: 'Remove team', removing: 'Removing…', title: (name: string) => `Remove ${name}?`,
    warning: 'This will delete the team and sign out all its members. You can’t undo this.'},
  es: {remove: 'Eliminar equipo', removing: 'Eliminando…', title: (name: string) => `¿Eliminar el equipo ${name}?`,
    warning: 'Se eliminará el equipo y se cerrará la sesión de todos sus miembros. Esta acción no se puede deshacer.'},
}

export function RemoveTeam({team, scope, language, disabled, refresh, handleAccessError}: {
  team: Team, scope: HostScope, language: Language, disabled: boolean,
  refresh: () => void, handleAccessError: (error: unknown) => boolean,
}) {
  const words = labels[language]
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController>(undefined)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => () => pending.current?.abort(), [])

  async function remove() {
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setFailed(false)
    try {
      await removeGuestTeam(scope, team.id, controller.signal)
    } catch (error) {
      if (controller.signal.aborted || handleAccessError(error)) return
      if (!(error instanceof TeamAccessError && error.message === 'team_unavailable')) {
        setFailed(true)
        return
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
    if (controller.signal.aborted) return
    dialog.current?.close()
    refresh()
  }

  return <>
    <button className={styles.remove} disabled={disabled} aria-label={words.remove + ' · ' + team.displayName}
      aria-haspopup="dialog" onClick={() => { setFailed(false); dialog.current?.showModal() }}>{words.remove}</button>
    <dialog ref={dialog} className={styles.confirm} aria-label={words.title(team.displayName)}
      onCancel={event => { if (busy) event.preventDefault() }}>
      <h2>{words.title(team.displayName)}</h2>
      <p>{words.warning}</p>
      <RequestError reserve={copy[language].unavailable} message={failed ? copy[language].unavailable : undefined} />
      <button className="tertiary" disabled={busy} onClick={() => dialog.current?.close()}>{copy[language].cancel}</button>
      <RequestButton busy={busy} onClick={remove} label={words.remove} progress={words.removing} />
    </dialog>
  </>
}
