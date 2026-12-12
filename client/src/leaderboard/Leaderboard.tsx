import { useEffect, useRef, useState } from 'react'
import { TeamAccessError, type Phase, type TeamSession } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readLeaderboard, type LeaderboardResponse } from './api'
import { leaderboardCopy } from './language'
import styles from './Leaderboard.module.css'

const pollInterval = 5000
const maxBackoff = 60000

export function Leaderboard({gameId, session, restoreSession, language, observePhase}: {
  observePhase: (phase: Phase) => void,
  gameId: string, session: TeamSession, restoreSession: () => void, language: Language,
}) {
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse>()
  const standings = leaderboard?.standings
  const ended = leaderboard?.phase === 'ended'
  const cached = useRef<Awaited<ReturnType<typeof readLeaderboard>>>(null)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  function requestRefresh() {
    setFailed(false)
    setReload(value => value + 1)
  }
  const words = leaderboardCopy[language]

  const sessionId = session.sessionId
  useEffect(() => {
    const controller = new AbortController()
    let delay = pollInterval
    let timer: number | undefined
    function stop() {
      window.clearTimeout(timer)
      controller.abort()
    }
    // The session probe can fail offline. Revalidate this authorized view independently.
    function resume() {
      if (document.visibilityState !== 'visible') stop()
      else if (cached.current?.leaderboard.phase !== 'ended') setReload(value => value + 1)
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    async function refresh() {
      try {
        const result = await readLeaderboard(gameId, sessionId, controller.signal, cached.current?.etag)
        if (controller.signal.aborted) return
        if (result) {
          cached.current = result
          setLeaderboard(result.leaderboard)
          observePhase(result.leaderboard.phase)
        }
        setFailed(false)
        delay = pollInterval
        if (cached.current?.leaderboard.phase === 'playing') timer = window.setTimeout(refresh, delay)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_required', 'session_expired', 'session_changed'].includes(error.message)) {
          restoreSession()
        } else {
          setFailed(true)
          delay = Math.min(2 * delay, maxBackoff)
          if (cached.current?.leaderboard.phase !== 'ended') timer = window.setTimeout(refresh, delay)
        }
      }
    }
    if (document.visibilityState === 'visible') void refresh()
    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      stop()
    }
  }, [gameId, sessionId, restoreSession, reload, observePhase])

  return <>
    {failed && <div role="alert">
      <p>{copy[language].unavailable}</p>
      <button onClick={requestRefresh}>{copy[language].retry}</button>
    </div>}
    {ended && !failed && <button onClick={requestRefresh}>{words.refresh}</button>}
    {!standings && !failed && <p role="status">{copy[language].loading}</p>}
    {standings && (standings.length
      ? <Standings standings={standings} teamId={session.team.id} language={language} />
      : <p role="status">{ended ? words.emptyFinal : words.empty}</p>)}
  </>
}

export function Standings({standings, teamId, language}: {
  standings: LeaderboardResponse['standings'], teamId: string, language: Language,
}) {
  const words = leaderboardCopy[language]
  return <table className={styles.standings} aria-label={words.title}>
      <thead><tr>
        <th scope="col">{words.rank}</th>
        <th scope="col">{words.team}</th>
        <th scope="col">{words.bingos}</th>
        <th scope="col">{words.bonus}</th>
        <th scope="col">{words.total}</th>
      </tr></thead>
      <tbody>{standings.map((team, index) => {
        const tied = team.rank === standings[index - 1]?.rank || team.rank === standings[index + 1]?.rank
        const ours = team.id === teamId
        return <tr key={team.id} data-ours={ours}>
          <td>{words.ordinal(team.rank)}{tied && <small> ( {words.tied} )</small>}</td>
          <th scope="row">{team.displayName}{ours && <small>{words.yours}</small>}</th>
          <td>{team.bingoCount}</td>
          <td>{team.bonusPoints}</td>
          <td>{team.totalPoints}</td>
        </tr>
      })}</tbody>
    </table>
}
