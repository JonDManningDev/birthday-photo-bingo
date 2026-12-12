import {clearGameRecoveryPhotos} from '../photo-uploads/recovery'
import {RequestButton, RequestError} from '../RequestControls'
import {openHostControls, resetGameRoute} from '../navigation'
import {HostSignIn} from '../host-access/HostClaim'
import {hostCopy} from '../host-access/language'
import {readStoredValue, storeValue} from '../storage'
import { GameShell, JoinedGame, NoBoardGame, type LanguageControls } from '../GameShell'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createTeam, joinTeam, readLobby, type Lobby, readCurrentGame, readSession, TeamAccessError, type ListedTeam, type SessionContext, type TeamSession, type HostAccess } from './api'
import { copy, type Language } from './language'
import styles from './TeamAccess.module.css'

type AccessForm = {kind: 'create' | 'host'} | {kind: 'confirm' | 'join', team: ListedTeam}

type View = { kind: 'loading' | 'unavailable' } | { kind: 'picker', lobby: Lobby, expired: boolean }
  | { kind: 'joined', session: TeamSession, hostAccess: HostAccess, created?: boolean }

function joinedView({hostAccess, ...session}: SessionContext) {
  return {kind: 'joined', session, hostAccess} as const
}

function OpeningGame({language}: {language: Language}) {
  return <section className={styles.panel} role="status">
    {copy[language].loading}
    <div aria-hidden="true" className={styles.skeleton} />
  </section>
}

export function CurrentGame(controls: LanguageControls) {
  const [gameId, setGameId] = useState<string>()
  const [failure, setFailure] = useState<'party_not_ready' | 'unavailable'>()
  useEffect(() => {
    if (failure) return
    const controller = new AbortController()
    const {signal} = controller
    readCurrentGame(signal).then(game => {
      if (!signal.aborted) setGameId(game.id)
    }).catch(error => {
      if (!signal.aborted) setFailure(error instanceof TeamAccessError && error.message === 'party_not_ready'
        ? 'party_not_ready' : 'unavailable')
    })
    return () => controller.abort()
  }, [failure])

  if (gameId) return <TeamAccess gameId={gameId} {...controls} />
  const words = copy[controls.language]
  return <GameShell {...controls} title={words.title}>
    {failure ? <section className={styles.panel}>
      <p role="alert">{words[failure]}</p>
      <button onClick={() => setFailure(undefined)}>{words.retry}</button>
    </section> : <OpeningGame language={controls.language} />}
  </GameShell>
}

export function TeamAccess({ gameId, language, changeLanguage }: { gameId: string } & LanguageControls) {
  const words = copy[language]
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [form, setForm] = useState<AccessForm>()
  const [reload, setReload] = useState(0)
  const restoreSession = useCallback((session?: SessionContext) => {
    if (session) {
      setView(current => {
        const joined = joinedView(session)
        // A delayed Start lookup cannot replace a newer host session or undo sign-out.
        if (current.kind === 'joined' && current.session.sessionId === session.sessionId) {
          return {...joined, hostAccess: current.hostAccess}
        }
        return joined
      })
      return
    }
    setView({ kind: 'loading' })
    setReload(value => value + 1)
  }, [])
  const pendingRead = useRef<AbortController | null>(null)
  const access = view.kind === 'joined' ? view.hostAccess : null
  const sessionId = view.kind === 'joined' ? view.session.sessionId : undefined
  const setAccess = useCallback((next: HostAccess) => {
    setView(current => {
      if (current.kind !== 'joined' || current.session.sessionId !== sessionId || current.hostAccess?.hostSessionId !== access?.hostSessionId) return current
      return {...current, hostAccess: next}
    })
    pendingRead.current?.abort()
  }, [sessionId, access])

  useEffect(() => {
    if (!access) return
    const remaining = Date.parse(access.expiresAt) - Date.now()
    const timeout = window.setTimeout(() => {
      setAccess(null)
      // Check for parent expiry too, without looping if the phone clock is ahead.
      if (remaining > 0) setReload(value => value + 1)
    }, Math.max(0, remaining))
    return () => window.clearTimeout(timeout)
  }, [access, setAccess])
  const hostKey = 'bingo.host.' + gameId
  useEffect(() => {
    if (sessionId) storeValue(hostKey, access ? 'yes' : null)
  }, [hostKey, sessionId, access])

  useEffect(() => {
    if (!access) return
    // Revocation affects controls only. Keep the team board and its drafts mounted.
    function revoke(event: StorageEvent) {
      if (event.key === hostKey && event.newValue === null) setAccess(null)
    }
    window.addEventListener('storage', revoke)
    return () => window.removeEventListener('storage', revoke)
  }, [access, hostKey, setAccess])

  const joinedKey = 'bingo.joined.' + gameId
  const joinedHere = useRef(false)
  const [initialMarker] = useState(() => readStoredValue(joinedKey))
  const lastMarker = useRef(initialMarker)

  // A fresh opaque marker distinguishes even a leave and rejoin while another tab sleeps.
  // Only a user action rotates it. Restoring from the cookie must not wake peers repeatedly.
  const rememberJoin = useCallback((newJoin: boolean) => {
    joinedHere.current = true
    if (newJoin || !readStoredValue(joinedKey)) storeValue(joinedKey, crypto.randomUUID())
    lastMarker.current = readStoredValue(joinedKey)
  }, [joinedKey])

  const resetMembership = useCallback(() => {
    pendingRead.current?.abort()
    joinedHere.current = false
    setForm(undefined)
    resetGameRoute()
    restoreSession()
  }, [restoreSession])

  const leftTeam = useCallback(() => {
    storeValue(joinedKey, null)
    storeValue(hostKey, null)
    lastMarker.current = null
    resetMembership()
  }, [hostKey, joinedKey, resetMembership])

  useEffect(() => {
    function synchronize() {
      const current = readStoredValue(joinedKey)
      if (lastMarker.current === current) return
      lastMarker.current = current
      resetMembership()
    }
    window.addEventListener('storage', synchronize)
    document.addEventListener('visibilitychange', synchronize)
    window.addEventListener('pageshow', synchronize)
    return () => {
      window.removeEventListener('storage', synchronize)
      document.removeEventListener('visibilitychange', synchronize)
      window.removeEventListener('pageshow', synchronize)
    }
  }, [joinedKey, resetMembership])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function restore() {
      try {
        let expired = false
        try {
          pendingRead.current = controller
          const session = await readSession(gameId, signal)
          if (!signal.aborted) {
            rememberJoin(false)
            setView(joinedView(session))
            setForm(undefined)
          }
          return
        } catch (error) {
          if (!(error instanceof TeamAccessError) || !['session_expired', 'session_required'].includes(error.message)) throw error
          if (signal.aborted) return
          void clearGameRecoveryPhotos(gameId)
          pendingRead.current = null
          setView({kind: 'loading'})
          // The cookie can belong to a different game on this host.
          expired = joinedHere.current || readStoredValue(joinedKey) !== null
        }
        const lobby = await readLobby(gameId, signal)
        if (!signal.aborted) setView({kind: 'picker', lobby, expired})
      } catch {
        if (!signal.aborted) setView(current => current.kind === 'joined' ? current : {kind: 'unavailable'})
      }
    }
    void restore()
    return () => controller.abort()
  }, [gameId, joinedKey, reload, rememberJoin])

  const refreshLobby = useRef<() => void>(undefined)
  const lobby = view.kind === 'picker' ? view.lobby : undefined
  useEffect(() => {
    if (!lobby) return
    let timer: number | undefined
    let request: AbortController | undefined

    function schedule() {
      if (document.visibilityState === 'visible') timer = window.setTimeout(refresh, 5000)
    }
    async function refresh() {
      window.clearTimeout(timer)
      if (document.visibilityState !== 'visible') {
        request?.abort()
        request = undefined
        return
      }
      if (request) return
      const controller = new AbortController()
      request = controller
      try {
        const next = await readLobby(gameId, controller.signal, lobby)
        if (!controller.signal.aborted && next !== lobby) {
          setView(current => current.kind === 'picker' && current.lobby === lobby ? {...current, lobby: next} : current)
        }
      } catch {
        // Keep the last roster and the current form while offline.
      } finally {
        if (!controller.signal.aborted) {
          request = undefined
          schedule()
        }
      }
    }
    refreshLobby.current = () => {
      // A poll started before the conflict can still carry the older roster.
      request?.abort()
      request = undefined
      void refresh()
    }
    schedule()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('pageshow', refresh)
      refreshLobby.current = undefined
      window.clearTimeout(timer)
      request?.abort()
    }
  }, [gameId, lobby])

  useEffect(() => {
    if (view.kind !== 'joined') return
    const refresh = () => {
      if (document.visibilityState === 'visible') setReload(value => value + 1)
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [view.kind])

  if (view.kind === 'joined') {
    const {session} = view
    const notice = view.created && <div className={styles.notice}>
      <p role="status">{words.created}</p>
      <button className="tertiary" onClick={() => setView({...view, created: false})}>{words.dismiss}</button>
    </div>
    if (session.boardId === null) return <NoBoardGame host={{access, setAccess}} key={session.sessionId} gameId={gameId} session={session}
      notice={notice} language={language} changeLanguage={changeLanguage} restoreSession={restoreSession} leftTeam={leftTeam} />
    return <JoinedGame host={{access, setAccess}} key={session.sessionId} gameId={gameId} session={session}
      notice={notice} language={language} changeLanguage={changeLanguage} restoreSession={restoreSession} leftTeam={leftTeam} />
  }

  return <GameShell language={language} changeLanguage={changeLanguage} title={words.title}>{accessPage()}</GameShell>

  function accessPage() {
    if (view.kind === 'unavailable') return <section className={styles.panel}>
      <p role="alert">{words.unavailable}</p>
      <button onClick={() => { setView({ kind: 'loading' }); setReload(value => value + 1) }}>{words.retry}</button>
    </section>
    if (view.kind !== 'picker') return <OpeningGame language={language} />

    function joined(session: SessionContext) {
      rememberJoin(true)
      setForm(undefined)
      if (session.hostAccess) openHostControls()
      setView({...joinedView(session), created: form?.kind === 'create'})
    }
    const back = () => setForm(undefined)

    const {teams, canCreateTeam, canClaimHost} = view.lobby
    const refresh = () => refreshLobby.current?.()
    if (form?.kind === 'host') return <HostSignIn mode="claim" gameId={gameId} language={language} joined={joined}
      back={back} refresh={refresh} closed={canClaimHost ? undefined : teams.some(team => team.isHostTeam) ? 'host_claimed' : 'claim_closed'} />
    const removed = form && 'team' in form && !teams.some(team => team.id === form.team.id)
    if (form?.kind === 'confirm') return <section className={styles.panel}>
      <h2>{words.joinQuestion(form.team.displayName)}</h2>
      {removed && <p role="alert">{words.team_unavailable}</p>}
      <div className={styles.actions}>
        <button autoFocus disabled={removed} className={styles.primary} onClick={() => setForm({kind: 'join', team: form.team})}>{words.continue}</button>
        <button className={styles.back} onClick={back}>{words.cancel}</button>
      </div>
    </section>
    if (form) return <PinForm gameId={gameId} team={form.kind === 'join' ? form.team : undefined}
      language={language} back={back} joined={joined} refresh={refresh} available={form.kind === 'join' ? !removed : canCreateTeam} />

    return <section className={styles.panel}>
      <h2>{words.choose}</h2>
      {view.expired && <p role="alert">{words.session_expired}</p>}
      {teams.length === 0 && <p>{words.empty}</p>}
      <div className={styles.teams}>{teams.map(team =>
        <button key={team.id} className={styles.team} onClick={() => setForm({kind: 'confirm', team})}>
          {team.displayName}
        </button>,
      )}</div>
      <div className={styles.actions}>
        {canCreateTeam && <button className={styles.primary} onClick={() => setForm({kind: 'create'})}>{words.create}</button>}
        {canClaimHost &&
          <button onClick={() => setForm({kind: 'host'})}>{hostCopy[language].claim}</button>}
      </div>
    </section>
  }
}

type PinError = 'invalid_pin' | 'invalid_name' | 'name_taken' | 'pin_mismatch' | 'invalid_format' |
  'creation_closed' | 'already_joined' | 'team_unavailable' | 'too_many_guesses' | 'unavailable'

function PinForm({gameId, team, language, joined, back, available, refresh}: {
  available: boolean, refresh: () => void
  gameId: string, team: ListedTeam | undefined, language: Language, joined: (session: SessionContext) => void, back: () => void,
}) {
  const [displayName, setDisplayName] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [failureCode, setError] = useState<PinError>()
  const error = available ? failureCode : team ? 'team_unavailable' : 'creation_closed'
  const closed = error === 'creation_closed' || error === 'team_unavailable'
  const words = copy[language]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || closed) return
    const name = displayName.trim()
    if (!team && ([...name].length < 2 || [...name].length > 30)) return setError('invalid_name')
    if (!/^[0-9]{4}$/.test(pin)) return setError('invalid_format')
    if (!team && pin !== confirmPin) return setError('pin_mismatch')
    setBusy(true)
    setError(undefined)
    try {
      joined(team ? await joinTeam(gameId, team.id, pin) : await createTeam(gameId, name, pin, confirmPin))
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      if (['team_unavailable', 'creation_closed', 'name_taken'].includes(code)) refresh()
      switch (code) {
        case 'invalid_pin': case 'too_many_guesses': case 'invalid_name': case 'name_taken':
        case 'pin_mismatch': case 'creation_closed': case 'team_unavailable': case 'already_joined':
          setError(code)
          break
        default: setError('unavailable')
      }
      setBusy(false)
    }
  }
  return <form className={styles.panel} onSubmit={submit} noValidate onChange={() => { if (!closed) setError(undefined) }}>
    <h2>{team ? team.displayName : words.create}</h2>
    {!team && <>
      <label className={styles.label} htmlFor="team-name">{words.teamName}</label>
      <input id="team-name" className={styles.name} autoFocus required value={displayName} disabled={busy}
        onChange={event => setDisplayName(event.target.value)} />
    </>}
    <label className={styles.label} htmlFor="team-pin">{team?.isHostTeam ? hostCopy[language].pin : words.pin}</label>
    <input id="team-pin" className={styles.pin} type="password" inputMode="numeric" pattern="[0-9]{4}"
      autoComplete="off" maxLength={4} autoFocus={!!team} required value={pin} disabled={busy}
      onChange={event => setPin(event.target.value)} />
    {!team && <>
      <label className={styles.label} htmlFor="confirm-pin">{words.confirmPin}</label>
      <input id="confirm-pin" className={styles.pin} type="password" inputMode="numeric" pattern="[0-9]{4}"
        autoComplete="off" maxLength={4} required value={confirmPin} disabled={busy}
        onChange={event => setConfirmPin(event.target.value)} />
    </>}
    <RequestError reserve={words.already_joined}
      message={error && (team?.isHostTeam && error === 'invalid_pin' ? hostCopy[language].invalid_pin : words[error])} />
    <div className={styles.actions}>
      <RequestButton className={styles.primary} busy={busy} disabled={closed}
        label={team ? words.join : words.submit} progress={team ? words.joining : words.creating} />
      <button className={styles.back} type="button" disabled={busy} onClick={back}>{team ? words.back : words.cancel}</button>
    </div>
  </form>
}
