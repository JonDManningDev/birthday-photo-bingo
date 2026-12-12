import { useCallback, useEffect, useRef, useState } from 'react'
import { PhotoImage } from '../PhotoImage'
import { boardCopy } from '../board/language'
import { describeLine } from '../board/lines'
import type { HostState } from '../host-access/HostControls'
import { TeamAccessError, type TeamSession } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { logPhotoPath, readGameLog, type LogEntry } from './api'
import { logCopy } from './language'
import styles from './GameLog.module.css'

type Props = {
  session: TeamSession, language: Language, restoreSession: () => void, host: HostState,
}

export function GameLog(props: Props) {
  const [open, setOpen] = useState(false)
  const {host, session, language} = props
  if (!host.access || session.game.phase === 'before_start') return null
  return <section className={styles.log}>
    <button aria-expanded={open} onClick={() => setOpen(!open)}>{logCopy[language].title}</button>
    {open && <LogEntries key={host.access.expiresAt} expiresAt={host.access.expiresAt} {...props} />}
  </section>
}

function LogEntries({session, language, host, expiresAt, restoreSession}: Props & {expiresAt: string}) {
  const gameId = session.game.id
  const sessionId = session.sessionId
  const {setAccess} = host
  const closeHost = useCallback(() => setAccess(null), [setAccess])
  const [entries, setEntries] = useState<LogEntry[]>()
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const words = logCopy[language]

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
        const result = await readGameLog(gameId, sessionId, expiresAt, signal, etag.current)
        if (signal.aborted) return
        if (result) {
          etag.current = result.etag
          setEntries(result.data.entries)
        }
        setFailed(false)
        delay = 5000
        if (result?.data.entries.some(entry => entry.type === 'end')) return
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof TeamAccessError) {
          if (error.message === 'host_access_required') return closeHost()
          if (['session_expired', 'session_required', 'session_changed'].includes(error.message)) return restoreSession()
        }
        setFailed(true)
        delay = Math.min(60_000, delay * 2)
      }
      if (session.game.phase === 'playing') timer = window.setTimeout(refresh, delay)
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    if (document.visibilityState === 'visible') void refresh()
    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      stop()
    }
  }, [gameId, sessionId, session.game.phase, expiresAt, restoreSession, closeHost, reload])

  const query = search.trim().toLocaleLowerCase(language)
  const filtered = entries?.filter(entry => (!type || entry.type === type)
    && (!query || entry.team?.toLocaleLowerCase(language).includes(query)))
  const time = new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'medium'})
  return <>
    {failed && <p role="alert">{copy[language].unavailable}</p>}
    {!entries && !failed && <p role="status">{words.loading}</p>}
    {(entries || failed) && <button onClick={() => setReload(value => value + 1)}>
      {failed ? copy[language].retry : words.refresh}
    </button>}
    {filtered && <>
      <label>{words.search}<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>{words.filter}<select value={type} onChange={event => setType(event.target.value)}>
        <option value="">{words.all}</option>
        {Object.entries(words.events).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {filtered.length === 0 && <p role="status">{words.empty}</p>}
      <ol aria-label={words.title}>
        {filtered.map(entry => {
          const {score, team, challenge, photoVersionId} = entry
          const open = entry.id === expanded
          const summary = <>
            <time dateTime={entry.occurredAt}>{time.format(new Date(entry.occurredAt))}</time>
            <strong>{words.events[entry.type]}</strong>
            {team && <span>{team}</span>}
            {challenge && <span>{challenge[language]}</span>}
            {score && <span className={styles.points}>{boardCopy[language].points(score.pointsEarned)}</span>}
            {entry.hostSessionId !== undefined && <span>{entry.hostSessionId
              ? words.host + ' ' + entry.hostSessionId.slice(0, 8) : words.unknown}</span>}
          </>
          return <li key={entry.id}>
            {score || photoVersionId
              ? <button aria-expanded={open} onClick={() => setExpanded(open ? undefined : entry.id)}>{summary}</button>
              : <div>{summary}</div>}
            {open && <div className={styles.details}>
              <span>{words.serverTime} · {entry.occurredAt}</span>
              {score && <>
                <span>{words.lines} · {score.lineKeys.map(key => describeLine(key)[language]).join(', ') || words.none}</span>
                <span>{words.bonuses} · {score.milestones.join(', ') || words.none}</span>
              </>}
              {entry.processingStatus && <span>{words.current} · {words.status[entry.processingStatus]}</span>}
              {photoVersionId && entry.processingStatus === 'ready' &&
                <PhotoImage path={logPhotoPath(gameId, photoVersionId)} language={language}
                  alt={challenge?.[language] ?? words.events[entry.type]} restoreSession={restoreSession} denied={closeHost} />}
            </div>}
          </li>
        })}
      </ol>
    </>}
  </>
}
