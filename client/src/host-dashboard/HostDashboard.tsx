import {useEffect, useRef, useState} from 'react'
import {boardCopy} from '../board/language'
import {readinessCopy} from '../game-readiness/language'
import {useHostRead, type HostView} from '../host-access/useHostRead'
import {Standings} from '../leaderboard/Leaderboard'
import {leaderboardCopy} from '../leaderboard/language'
import {copy, type Language} from '../team-access/language'
import {confirmEnd, readDashboard, type Dashboard} from './api'
import {dashboardCopy} from './language'
import styles from './HostDashboard.module.css'

export function HostDashboard(view: HostView & {teamId: string}) {
  const {scope, language, observePhase, teamId} = view
  const dialog = useRef<HTMLDialogElement>(null)
  const write = useRef<AbortController>(undefined)
  const [ending, setEnding] = useState(false)
  const [endFailed, setEndFailed] = useState(false)
  const words = dashboardCopy[language]
  const leaderboard = leaderboardCopy[language]

  const {data, failed, retry, replaceData, handleAccessError} = useHostRead(
    view, readDashboard, ending, result => observePhase(result.phase),
  )

  useEffect(() => () => write.current?.abort(), [])
  async function end() {
    const controller = new AbortController()
    write.current = controller
    setEnding(true)
    setEndFailed(false)
    try {
      await confirmEnd(scope, controller.signal)
      if (controller.signal.aborted) return
      dialog.current?.close()
      observePhase('ended')
      // A scoring photo may have committed since the last poll. Fetch final standings before showing them.
      replaceData()
    } catch (error) {
      if (!controller.signal.aborted && !handleAccessError(error)) setEndFailed(true)
    } finally {
      if (!controller.signal.aborted) setEnding(false)
    }
  }

  return <section className={styles.dashboard}>
    {failed && <div role="alert">
      <p>{copy[language].unavailable}</p>
      <button onClick={retry}>{copy[language].retry}</button>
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
      {data.phase === 'ended' && !failed && <button onClick={retry}>{leaderboard.refresh}</button>}
      <h2>{data.phase === 'ended' ? words.finals : leaderboard.title}</h2>
      <Standings standings={data.standings} teamId={teamId} language={language} />
    </>}
  </section>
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
