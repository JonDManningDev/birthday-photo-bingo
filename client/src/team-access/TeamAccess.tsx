import {readStoredValue, storeValue} from '../storage'
import { GameShell, JoinedGame, NoBoardGame, type LanguageControls } from '../GameShell'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { joinTeam, listTeams, readCurrentGame, readSession, TeamAccessError, type ListedTeam, type SessionContext, type TeamSession, type HostAccess } from './api'
import { copy, type Language } from './language'
import styles from './TeamAccess.module.css'

type View = { kind: 'loading' | 'unavailable' } | { kind: 'picker', teams: ListedTeam[], expired: boolean }
  | { kind: 'joined', session: TeamSession, hostAccess: HostAccess }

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
  const [selected, setSelected] = useState<ListedTeam>()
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
  const [renewingId, setRenewingId] = useState<string>()
  const renewing = !!access && renewingId === access.hostSessionId
  const setRenewing = (value: boolean) => setRenewingId(value ? access?.hostSessionId : undefined)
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
  const joinedKey = 'bingo.joined.' + gameId
  const joinedHere = useRef(false)

  const rememberJoin = useCallback(() => {
    joinedHere.current = true
    storeValue(joinedKey, 'yes')
  }, [joinedKey])

  useEffect(() => {
    // The old cookie is revoked before the password response installs the replacement.
    if (renewing) return
    const controller = new AbortController()
    const { signal } = controller
    async function restore() {
      try {
        let expired = false
        try {
          pendingRead.current = controller
          const session = await readSession(gameId, signal)
          if (!signal.aborted) {
            rememberJoin()
            setView(joinedView(session))
            setSelected(undefined)
          }
          return
        } catch (error) {
          if (!(error instanceof TeamAccessError) || !['session_expired', 'session_required'].includes(error.message)) throw error
          if (signal.aborted) return
          pendingRead.current = null
          setView({kind: 'loading'})
          // The cookie can belong to a different game on this host.
          expired = joinedHere.current || readStoredValue(joinedKey) === 'yes'
        }
        const { teams } = await listTeams(gameId, signal)
        if (!signal.aborted) setView({ kind: 'picker', teams, expired })
      } catch {
        if (!signal.aborted) setView(current => current.kind === 'joined' ? current : {kind: 'unavailable'})
      }
    }
    void restore()
    return () => controller.abort()
  }, [gameId, joinedKey, reload, renewing, rememberJoin])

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
    if (session.boardId === null) return <NoBoardGame host={{access, setAccess, renewing, setRenewing}} key={session.sessionId} gameId={gameId} session={session}
      language={language} changeLanguage={changeLanguage} restoreSession={restoreSession} />
    return <JoinedGame host={{access, setAccess, renewing, setRenewing}} key={session.sessionId} gameId={gameId} session={session}
      language={language} changeLanguage={changeLanguage} restoreSession={restoreSession} />
  }

  return <GameShell language={language} changeLanguage={changeLanguage} title={words.title}>{accessPage()}</GameShell>

  function accessPage() {
    if (view.kind === 'unavailable') return <section className={styles.panel}>
      <p role="alert">{words.unavailable}</p>
      <button onClick={() => { setView({ kind: 'loading' }); setReload(value => value + 1) }}>{words.retry}</button>
    </section>
    if (view.kind !== 'picker') return <OpeningGame language={language} />

    if (selected) return <PinForm gameId={gameId} team={selected} language={language} back={() => setSelected(undefined)}
      joined={session => {
        rememberJoin()
        setSelected(undefined)
        setView(joinedView(session))
      }} />

    return <section className={styles.panel}>
      <h2>{words.choose}</h2>
      {view.expired && <p role="alert">{words.session_expired}</p>}
      {view.teams.length === 0 && <p>{words.empty}</p>}
      <div className={styles.teams}>{view.teams.map(team =>
        <button key={team.id} className={styles.team} onClick={() => setSelected(team)}>
          {team.displayName}{team.alreadyJoined && <small>{words.already}</small>}
        </button>,
      )}</div>
    </section>
  }
}

function PinForm({ gameId, team, language, joined, back }: {
  gameId: string, team: ListedTeam, language: Language, joined: (session: SessionContext) => void, back: () => void,
}) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'invalid_pin' | 'too_many_guesses' | 'unavailable'>()
  const words = copy[language]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !/^[0-9]{4}$/.test(pin)) return
    setBusy(true)
    setError(undefined)
    try {
      joined(await joinTeam(gameId, team.id, pin))
    } catch (failure) {
      const code = failure instanceof TeamAccessError ? failure.message : ''
      setError(code === 'invalid_pin' || code === 'too_many_guesses' ? code : 'unavailable')
      setBusy(false)
    }
  }
  return <form className={styles.panel} onSubmit={submit}>
    <h2>{team.displayName}</h2>
    <label className={styles.label} htmlFor="team-pin">{words.pin}</label>
    <input id="team-pin" className={styles.pin} type="password" inputMode="numeric" pattern="[0-9]{4}"
      autoComplete="off" maxLength={4} autoFocus required value={pin} disabled={busy}
      onChange={event => { setPin(event.target.value); setError(undefined) }} />
    {error && <p role="alert">{words[error]}</p>}
    <div className={styles.actions}>
      <button className={styles.primary} disabled={busy || !/^[0-9]{4}$/.test(pin)}>{busy ? words.joining : words.join}</button>
      <button type="button" disabled={busy} onClick={back}>{words.back}</button>
    </div>
  </form>
}
