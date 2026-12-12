import { useEffect, useRef, useState } from 'react'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readLeaderboard, type LeaderboardResponse } from './api'
import { leaderboardCopy } from './language'
import styles from './Leaderboard.module.css'

const pollInterval = 5000
const maxBackoff = 60000

export function Leaderboard({gameId, session, restoreSession, language}: {
  gameId: string, session: SessionContext, restoreSession: () => void, language: Language,
}) {
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse>()
  const standings = leaderboard?.standings
  const ended = leaderboard?.phase === 'ended'
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const requested = useRef(false)
  function requestRefresh() {
    requested.current = true
    setFailed(false)
    setReload(value => value + 1)
  }
  const words = leaderboardCopy[language]

  useEffect(() => {
    if (document.visibilityState !== 'visible' || (ended && !requested.current)) return
    requested.current = false
    const controller = new AbortController()
    let delay = pollInterval
    let timer: number | undefined
    function stop() {
      window.clearTimeout(timer)
      controller.abort()
    }
    // TeamAccess restores the session on foreground or reconnect, triggering one fresh read.
    function suspend() {
      if (document.visibilityState !== 'visible') stop()
    }
    document.addEventListener('visibilitychange', suspend)
    async function refresh() {
      try {
        const result = await readLeaderboard(gameId, session.sessionId, controller.signal, etag.current)
        if (controller.signal.aborted) return
        if (result) {
          etag.current = result.etag
          setLeaderboard(result.leaderboard)
        }
        setFailed(false)
        delay = pollInterval
        if (!ended && (!result || result.leaderboard.phase === 'playing')) timer = window.setTimeout(refresh, delay)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_required', 'session_expired', 'session_changed'].includes(error.message)) {
          restoreSession()
        } else {
          setFailed(true)
          delay = Math.min(2 * delay, maxBackoff)
          if (!ended) timer = window.setTimeout(refresh, delay)
        }
      }
    }
    void refresh()
    return () => {
      document.removeEventListener('visibilitychange', suspend)
      stop()
    }
  }, [gameId, session, restoreSession, reload, ended])

  return <>
    {failed && <div role="alert">
      <p>{copy[language].unavailable}</p>
      <button onClick={requestRefresh}>{copy[language].retry}</button>
    </div>}
    {ended && !failed && <button onClick={requestRefresh}>{words.refresh}</button>}
    {!standings && !failed && <p role="status">{copy[language].loading}</p>}
    {standings && <table className={styles.standings} aria-label={words.title}>
      <thead><tr>
        <th scope="col">{words.rank}</th>
        <th scope="col">{words.team}</th>
        <th scope="col">{words.bingos}</th>
        <th scope="col">{words.bonus}</th>
        <th scope="col">{words.total}</th>
      </tr></thead>
      <tbody>{standings.map((team, index) => {
        const tied = team.rank === standings[index - 1]?.rank || team.rank === standings[index + 1]?.rank
        const ours = team.id === session.team.id
        return <tr key={team.id} data-ours={ours}>
          <td>{words.ordinal(team.rank)}{tied && <small> ( {words.tied} )</small>}</td>
          <th scope="row">{team.displayName}{ours && <small>{words.yours}</small>}</th>
          <td>{team.bingoCount}</td>
          <td>{team.bonusPoints}</td>
          <td>{team.totalPoints}</td>
        </tr>
      })}</tbody>
    </table>}
  </>
}
