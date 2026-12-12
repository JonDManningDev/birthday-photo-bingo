import {useEffect, useEffectEvent, useRef, useState} from 'react'
import type {HostState} from '../host-access/HostControls'
import {TeamAccessError, type TeamSession} from '../team-access/api'
import {copy, type Language} from '../team-access/language'
import {confirmStart, readReadiness, saveParticipation, type Readiness} from './api'
import {readinessCopy} from './language'
import styles from './GameReadiness.module.css'

export function GameReadiness({session, language, host, restoreSession}: {
  session: TeamSession, language: Language, host: HostState, restoreSession: () => void,
}) {
  const gameId = session.game.id
  const sessionId = session.sessionId
  const [data, setData] = useState<Readiness>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [reviewedChoice, setReviewedChoice] = useState<boolean>()
  const review = reviewedChoice !== undefined
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<'participation_changed' | 'not_ready' | 'startFailed'>()
  const [pendingChoice, setPendingChoice] = useState<boolean>()
  const saving = pendingChoice !== undefined
  const [saveFailed, setSaveFailed] = useState(false)
  const write = useRef<AbortController>(undefined)
  const etag = useRef<string>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const words = readinessCopy[language]

  function handleAccessError(error: unknown) {
    if (!(error instanceof TeamAccessError)) return false
    if (error.message === 'host_access_required') host.setAccess(null)
    else if (['session_required', 'session_expired', 'session_changed', 'already_started'].includes(error.message)) restoreSession()
    else return false
    return true
  }
  const handleReadError = useEffectEvent(handleAccessError)

  useEffect(() => {
    if (saving || starting) return
    const controller = new AbortController()
    const {signal} = controller
    let timer: number | undefined
    let delay = 5000
    function stop() {
      window.clearTimeout(timer)
      controller.abort()
    }
    function resume() {
      if (document.visibilityState === 'visible') setReload(value => value + 1)
      else stop()
    }
    async function refresh() {
      try {
        const result = await readReadiness(gameId, sessionId, signal, etag.current)
        if (signal.aborted) return
        if (result) {
          if (result.data.phase !== 'before_start') return restoreSession()
          etag.current = result.etag
          setData(result.data)
        }
        setFailed(false)
        delay = 5000
      } catch (error) {
        if (signal.aborted || handleReadError(error)) return
        setFailed(true)
        delay = Math.min(60_000, 2 * delay)
      }
      timer = window.setTimeout(refresh, delay)
    }
    if (document.visibilityState === 'visible') void refresh()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [gameId, sessionId, restoreSession, reload, saving, starting])

  useEffect(() => () => write.current?.abort(), [])
  async function choose(hostTeamCompetes: boolean) {
    const controller = new AbortController()
    write.current = controller
    setPendingChoice(hostTeamCompetes)
    setSaveFailed(false)
    try {
      const saved = await saveParticipation(gameId, sessionId, hostTeamCompetes, controller.signal)
      if (controller.signal.aborted) return
      etag.current = undefined
      setData(saved)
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
      await confirmStart(gameId, sessionId, hostTeamCompetes, controller.signal)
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
      <button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button>
    </div>}
    {!data && !failed && <p role="status">{copy[language].loading}</p>}
    {data && <>
      {review
        ? <div><strong>{words.participation}</strong><p>{data.hostTeamCompetes ? words.play : words.only}</p></div>
        : <fieldset disabled={saving}>
            <legend>{words.participation}</legend>
            <label><input type="radio" name="participation" value="play" checked={pendingChoice ?? data.hostTeamCompetes}
              onChange={() => void choose(true)} />{words.play}</label>
            <label><input type="radio" name="participation" value="host-only" checked={!(pendingChoice ?? data.hostTeamCompetes)}
              onChange={() => void choose(false)} />{words.only}</label>
          </fieldset>}
      {saving ? <p role="status">{words.saving}</p>
        : <p>{data.hostTeamCompetes ? words.playDetail : words.onlyDetail}</p>}
      {saveFailed && <p role="alert">{words.saveFailed}</p>}
      <div>
        <strong>{words.teams} ({data.teams.length})</strong>
        <ul>{data.teams.map(team => <li key={team.id}>
          {team.displayName}{team.isHostTeam && ' · ' + words.participation}
          {!team.hasPin && ' · ' + words.missing}
        </li>)}</ul>
        <p>{words.competing} · {data.competitorCount}</p>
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
      {!blocked && !issue && <p role="status" className={styles.ready}>{words.ready}</p>}
      {review ? <>
        <p>{words.startDetail}</p>
        {issue && <p role="alert">{words[issue]}</p>}
        <button className={styles.primary} disabled={blocked} onClick={() => void start(reviewedChoice)}>
          {starting ? words.starting : words.start}
        </button>
        <button disabled={starting} onClick={switchView}>{words.back}</button>
      </>
        : <button className={styles.primary} disabled={blocked} onClick={switchView}>{words.review}</button>}
    </>}
  </section>
}
