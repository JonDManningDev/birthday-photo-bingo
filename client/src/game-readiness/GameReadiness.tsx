import {useEffect, useRef, useState} from 'react'
import {ResetTeamPin} from '../host-access/ResetTeamPin'
import {useHostRead, type HostView} from '../host-access/useHostRead'
import {TeamAccessError} from '../team-access/api'
import {copy} from '../team-access/language'
import {confirmStart, readReadiness, saveParticipation} from './api'
import {readinessCopy} from './language'
import styles from './GameReadiness.module.css'
import {RemoveTeam} from './RemoveTeam'

export function GameReadiness(view: HostView) {
  const {language, scope, restoreSession, observePhase} = view
  const [reviewedChoice, setReviewedChoice] = useState<boolean>()
  const review = reviewedChoice !== undefined
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<'participation_changed' | 'not_ready' | 'startFailed'>()
  const [pendingChoice, setPendingChoice] = useState<boolean>()
  const saving = pendingChoice !== undefined
  const [saveFailed, setSaveFailed] = useState(false)
  const write = useRef<AbortController>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const words = readinessCopy[language]

  const {data, failed, retry, replaceData, handleAccessError} = useHostRead(
    view, readReadiness, saving || starting, result => observePhase(result.phase),
  )

  useEffect(() => () => write.current?.abort(), [])
  async function choose(hostTeamCompetes: boolean) {
    const controller = new AbortController()
    write.current = controller
    setPendingChoice(hostTeamCompetes)
    setSaveFailed(false)
    try {
      const saved = await saveParticipation(scope, hostTeamCompetes, controller.signal)
      if (controller.signal.aborted) return
      replaceData(saved)
    } catch (error) {
      if (!controller.signal.aborted && !handleAccessError(error)) setSaveFailed(true)
    } finally {
      if (!controller.signal.aborted) setPendingChoice(undefined)
    }
  }

  async function start(hostTeamCompetes: boolean) {
    const controller = new AbortController()
    write.current = controller
    setStarting(true)
    setStartError(undefined)
    try {
      await confirmStart(scope, hostTeamCompetes, controller.signal)
      if (!controller.signal.aborted) restoreSession()
    } catch (error) {
      if (controller.signal.aborted || handleAccessError(error)) return
      const code = error instanceof TeamAccessError ? error.message : ''
      setStartError(code === 'participation_changed' || code === 'not_ready' ? code : 'startFailed')
      setStarting(false)
    }
  }

  function switchView() {
    setReviewedChoice(review ? undefined : data?.hostTeamCompetes)
    setStartError(undefined)
    heading.current?.focus()
    heading.current?.scrollIntoView({block: 'start'})
  }

  const changed = review && reviewedChoice !== data?.hostTeamCompetes
  const issue = changed ? 'participation_changed' : startError
  const blocked = !data || data.blockers.length > 0 || failed || saving || starting || issue === 'participation_changed'
  return <section className={styles.panel}>
    <h2 ref={heading} tabIndex={-1}>{review ? words.review : words.setup}</h2>
    {failed && <div role="alert">
      <p>{copy[language].unavailable}</p>
      <button onClick={retry}>{copy[language].retry}</button>
    </div>}
    {!data && !failed && <p role="status">{copy[language].loading}</p>}
    {data && <>
      {review
        ? <div className={styles.selection}>
            <strong>{words.participation}</strong>
            <p><span aria-hidden="true">✓ </span>{data.hostTeamCompetes ? words.play : words.only}</p>
          </div>
        : <fieldset disabled={saving}>
            <legend>{words.participation}</legend>
            <label><input type="radio" name="participation" value="play" checked={pendingChoice ?? data.hostTeamCompetes}
              onChange={() => void choose(true)} />{words.play}</label>
            <label><input type="radio" name="participation" value="host-only" checked={!(pendingChoice ?? data.hostTeamCompetes)}
              onChange={() => void choose(false)} />{words.only}</label>
          </fieldset>}
      <div className={styles.description} aria-busy={saving}>
        {/* Reserve the taller explanation at the current language and text size. */}
        <p aria-hidden={!data.hostTeamCompetes || saving}>{words.playDetail}</p>
        <p aria-hidden={data.hostTeamCompetes || saving}>{words.onlyDetail}</p>
      </div>
      <div>
        <strong>{words.teams} ({data.teams.length})</strong>
        <ul>{data.teams.map(team => <li key={team.id}>
          {team.displayName}{team.isHostTeam && ' · ' + words.participation}
          {!team.isHostTeam && !team.hasPin && ' · ' + words.missing}
          {!team.isHostTeam && <>
            <ResetTeamPin team={team} scope={scope} language={language} handleAccessError={handleAccessError} />
            {!review && data.phase === 'before_start' &&
              <RemoveTeam team={team} scope={scope} language={language} disabled={saving}
                refresh={retry} handleAccessError={handleAccessError} />}
          </>}
        </li>)}</ul>
        <p>{words.competing} · <span className={styles.count} aria-busy={saving}>{data.competitorCount}</span></p>
      </div>
      <div>
        <strong>{words.pool}</strong>
        <p>{words.selected} · {data.challengeCount}/{data.targetSize}</p>
        <p>{words.required} · {data.requiredCount}</p>
        {data.challengeCount > 0 && data.challengeCount < 16 && <p>{words.free} · {16 - data.challengeCount}</p>}
      </div>
      {data.blockers.length > 0 && <div role="alert">
        <strong>{words.blocked}</strong>
        <ul>{data.blockers.map(reason => <li key={reason}>{words[reason]}</li>)}</ul>
      </div>}
      {!data.blockers.length && !failed && !issue &&
        <p role="status" className={styles.ready} data-saving={saving}>
          <span aria-hidden={saving}>{words.ready}</span>
          <span aria-hidden={!saving}>{words.saving}</span>
        </p>}
      {review ? <>
        <p>{words.startDetail}</p>
        {issue && <p role="alert">{words[issue]}</p>}
        <button className={styles.primary} disabled={blocked} onClick={() => void start(reviewedChoice)}>
          {starting ? words.starting : words.start}
        </button>
        <button disabled={starting} onClick={switchView}>{words.back}</button>
      </>
        : <>
          <button className={styles.primary} disabled={blocked} onClick={switchView}>{words.review}</button>
          {saveFailed && <p role="alert">{words.saveFailed}</p>}
        </>}
    </>}
  </section>
}
