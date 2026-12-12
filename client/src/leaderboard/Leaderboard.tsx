import { useEffect, useState } from 'react'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readLeaderboard, type Standing } from './api'
import { leaderboardCopy } from './language'
import styles from './Leaderboard.module.css'

export function Leaderboard({gameId, session, restoreSession, language}: {
  gameId: string, session: SessionContext, restoreSession: () => void, language: Language,
}) {
  const [standings, setStandings] = useState<Standing[]>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const words = leaderboardCopy[language]

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const result = await readLeaderboard(gameId, session.sessionId, controller.signal)
        if (controller.signal.aborted) return
        setStandings(result.standings)
        setFailed(false)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_required', 'session_expired', 'session_changed'].includes(error.message)) {
          restoreSession()
        } else {
          setFailed(true)
        }
      }
    }
    void refresh()
    return () => controller.abort()
  }, [gameId, session, restoreSession, reload])

  return <>
    {failed && <div role="alert">
      <p>{copy[language].unavailable}</p>
      <button onClick={() => { setFailed(false); setReload(value => value + 1) }}>{copy[language].retry}</button>
    </div>}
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
