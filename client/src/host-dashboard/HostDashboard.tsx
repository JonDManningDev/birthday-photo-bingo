import {useEffect, useEffectEvent, useRef, useState} from 'react'
import {boardCopy} from '../board/language'
import {GameLog} from '../game-log/GameLog'
import {readinessCopy} from '../game-readiness/language'
import type {HostState} from '../host-access/HostControls'
import {Standings} from '../leaderboard/Leaderboard'
import {leaderboardCopy} from '../leaderboard/language'
import {TeamAccessError, type Phase, type TeamSession} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {readDashboard, type Dashboard} from './api'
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
  const closeHost = useEffectEvent(() => host.setAccess(null))
  const words = dashboardCopy[language]
  const leaderboard = leaderboardCopy[language]

  useEffect(() => {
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
        if (signal.aborted) return
        if (error instanceof TeamAccessError) {
          if (error.message === 'host_access_required') return closeHost()
          if (['session_expired', 'session_required', 'session_changed'].includes(error.message)) return restoreSession()
        }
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
  }, [gameId, sessionId, expiresAt, session.game.phase, observePhase, restoreSession, reload])

  return <>
    <section className={styles.dashboard}>
      {failed && <div role="alert">
        <p>{copy[language].unavailable}</p>
        <button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button>
      </div>}
      {!data && !failed && <p role="status">{copy[language].loading}</p>}
      {data && <>
        <Overview data={data} language={language} />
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
