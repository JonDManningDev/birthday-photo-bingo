import {useEffect, useEffectEvent, useRef, useState} from 'react'
import {boardCopy} from '../board/language'
import {GameLog} from '../game-log/GameLog'
import {readinessCopy} from '../game-readiness/language'
import type {HostState} from '../host-access/HostControls'
import {Standings} from '../leaderboard/Leaderboard'
import {leaderboardCopy} from '../leaderboard/language'
import {TeamAccessError, type Phase, type TeamSession} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {confirmEnd, readDashboard, type Dashboard} from './api'
import {dashboardCopy} from './language'
import styles from './HostDashboard.module.css'

export function HostDashboard({session, host, expiresAt, language, observePhase, restoreSession}: {
  session: TeamSession, host: HostState, expiresAt: string, language: Language,
  observePhase: (phase: Phase) => void, restoreSession: () => void,
}) {
  const gameId = session.game.id
  const sessionId = session.sessionId
  const [data, setData] = useState<Dashboard>()
  const [reload, setReload] = useState(0)
  const [failed, setFailed] = useState(false)
  const cached = useRef<Awaited<ReturnType<typeof readDashboard>>>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const write = useRef<AbortController>(undefined)
  const [ending, setEnding] = useState(false)
  const [endFailed, setEndFailed] = useState(false)
  const words = dashboardCopy[language]
  const leaderboard = leaderboardCopy[language]

  function handleAccessError(error: unknown) {
    if (!(error instanceof TeamAccessError)) return false
    if (error.message === 'host_access_required') host.setAccess(null)
    else if (['session_expired', 'session_required', 'session_changed', 'before_start'].includes(error.message)) restoreSession()
    else return false
    return true
  }
  const handleReadError = useEffectEvent(handleAccessError)

  useEffect(() => () => write.current?.abort(), [])
  async function end() {
    const controller = new AbortController()
    write.current = controller
    setEnding(true)
    setEndFailed(false)
    try {
      await confirmEnd(gameId, sessionId, controller.signal)
      if (controller.signal.aborted) return
      dialog.current?.close()
      observePhase('ended')
      // A scoring photo may have committed since the last poll. Fetch final standings before showing them.
      cached.current = null
      setData(undefined)
    } catch (error) {
      if (!controller.signal.aborted && !handleAccessError(error)) setEndFailed(true)
    } finally {
      if (!controller.signal.aborted) setEnding(false)
    }
  }

  useEffect(() => {
    if (ending) return
    const controller = new AbortController()
    const {signal} = controller
    let timer: number | undefined
    let delay = 5000
    function stop() {
      controller.abort()
      window.clearTimeout(timer)
    }
    function resume() {
      if (document.visibilityState !== 'visible') stop()
      else setReload(value => value + 1)
    }
    async function refresh() {
      try {
        const result = await readDashboard(gameId, sessionId, expiresAt, signal, cached.current?.etag)
        if (signal.aborted) return
        setFailed(false)
        if (result) {
          cached.current = result
          setData(result.data)
          observePhase(result.data.phase)
        }
        delay = 5000
      } catch (error) {
        if (signal.aborted || handleReadError(error)) return
        setFailed(true)
        delay = Math.min(60_000, delay * 2)
      }
      if (session.game.phase === 'playing' && cached.current?.data.phase !== 'ended') {
        timer = window.setTimeout(refresh, delay)
      }
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    if (document.visibilityState === 'visible') void refresh()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [gameId, sessionId, expiresAt, session.game.phase, observePhase, reload, ending])

  return <>
    <section className={styles.dashboard}>
      {failed && <div role="alert">
        <p>{copy[language].unavailable}</p>
        <button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button>
      </div>}
      {!data && !failed && <p role="status">{copy[language].loading}</p>}
      {data && <>
        <Overview data={data} language={language} />
        {data.phase === 'playing' && <>
          <button disabled={failed} onClick={() => { setEndFailed(false); dialog.current?.showModal() }}>{words.end}</button>
          <dialog ref={dialog} className={styles.overview + ' ' + styles.confirmation}
            aria-labelledby="confirm-end" aria-describedby="cutoff-rule" onCancel={event => { if (ending) event.preventDefault() }}>
            <h2 id="confirm-end">{words.confirm}</h2>
            <dl>
              <dt>{words.outstanding}</dt><dd>{data.counts.outstanding}</dd>
              <dt>{words.processingCount}</dt><dd>{data.counts.processing}</dd>
            </dl>
            <p id="cutoff-rule">{words.warning}</p>
            {endFailed && <p role="alert">{words.endFailed}</p>}
            {failed && <p role="alert">{copy[language].unavailable}</p>}
            <button disabled={ending} onClick={() => dialog.current?.close()}>{words.cancel}</button>
            <button className={styles.confirm} disabled={ending || failed} onClick={() => void end()}>
              {ending ? words.ending : words.finish}
            </button>
          </dialog>
        </>}
        {data.phase === 'ended' && !failed && <button onClick={() => setReload(value => value + 1)}>{leaderboard.refresh}</button>}
        <h2>{data.phase === 'ended' ? words.finals : leaderboard.title}</h2>
        <Standings standings={data.standings} teamId={session.team.id} language={language} />
      </>}
    </section>
    <GameLog session={session} host={host} restoreSession={restoreSession} language={language} />
  </>
}

function Overview({data, language}: {data: Dashboard, language: Language}) {
  const words = dashboardCopy[language]
  const {teams, counts} = data
  const competing = teams.filter(team => team.competes)
  const participants = competing.filter(team => team.counts.accepted > 0).length
  return <div className={styles.overview}>
    <h2>{words.overview}</h2>
    <p className={styles.status}>{boardCopy[language][data.phase]}</p>
    <dl>
      <dt>{words.participants}</dt><dd>{participants}/{competing.length}</dd>
      <dt>{words.accepted}</dt><dd>{counts.accepted}</dd>
      {data.phase === 'ended' && <><dt>{words.late}</dt><dd>{counts.late}</dd></>}
      <dt>{words.outstanding}</dt><dd>{counts.outstanding}</dd>
      <dt>{words.processing}</dt><dd>{counts.processing}</dd>
      <dt>{words.failed}</dt><dd>{counts.failed}</dd>
    </dl>
    <small>{words.note}</small>
    <ul className={styles.teams}>
      {teams.map(team => <li key={team.id}>
        <strong>{team.displayName}</strong> · {team.joined ? words.joined : words.waiting}
        <div>{team.competes ? words.accepted + ' · ' + team.counts.accepted : readinessCopy[language].only}</div>
        {team.attention.length > 0 && <ul>
          {team.attention.map(({challenge, status}, index) => <li key={index}>
            {challenge[language]} · {words[status]}
          </li>)}
        </ul>}
      </li>)}
    </ul>
  </div>
}
