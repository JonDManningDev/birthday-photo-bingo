import { useState } from 'react'
import { PhotoImage } from '../PhotoImage'
import { boardCopy } from '../board/language'
import { describeLine } from '../board/lines'
import { useHostRead, type HostView } from '../host-access/useHostRead'
import type { Team } from '../team-access/api'
import { copy } from '../team-access/language'
import { logPhotoPath, readGameLog } from './api'
import { logCopy } from './language'
import styles from './GameLog.module.css'

type LogView = HostView & {teams: Team[]}

export function GameLog(view: LogView) {
  const [open, setOpen] = useState(false)
  return <section className={styles.log}>
    <button aria-expanded={open} onClick={() => setOpen(!open)}>{logCopy[view.language].title}</button>
    {open && <LogEntries {...view} />}
  </section>
}

function LogEntries(view: LogView) {
  const {scope: {gameId}, language, closeHost, restoreSession, observePhase} = view
  const {data, failed, retry} = useHostRead(view, readGameLog, false, result => {
    if (result.entries.some(entry => entry.type === 'end')) observePhase('ended')
  })
  const entries = data?.entries
  const [teamId, setTeamId] = useState('')
  const [type, setType] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const words = logCopy[language]
  const thumbnailEvents = {...words.events, ...words.thumbnails}

  const filtered = entries?.filter(entry => (!type || entry.type === type)
    && (!teamId || entry.teamId === teamId))
  const time = new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'medium'})
  return <>
    {failed && <p role="alert">{copy[language].unavailable}</p>}
    {!entries && !failed && <p role="status">{words.loading}</p>}
    {(entries || failed) && <button onClick={retry}>
      {failed ? copy[language].retry : words.refresh}
    </button>}
    {filtered && <>
      <label>{words.team}<select value={teamId} onChange={event => setTeamId(event.target.value)}>
        <option value="">{words.allTeams}</option>
        {view.teams.map(team => <option key={team.id} value={team.id}>{team.displayName}</option>)}
      </select></label>
      <label>{words.filter}<select value={type} onChange={event => setType(event.target.value)}>
        <option value="">{words.all}</option>
        {Object.entries(words.events).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {filtered.length === 0 && <p role="status">{words.empty}</p>}
      <ol aria-label={words.title}>
        {filtered.map(entry => {
          const {score, team, challenge, photoVersionId} = entry
          const eventName = (entry.thumbnailOnly ? thumbnailEvents : words.events)[entry.type]
          const open = entry.id === expanded
          const summary = <>
            <time dateTime={entry.occurredAt}>{time.format(new Date(entry.occurredAt))}</time>
            <strong>{eventName}</strong>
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
                  alt={challenge?.[language] ?? eventName} restoreSession={restoreSession} denied={closeHost} />}
            </div>}
          </li>
        })}
      </ol>
    </>}
  </>
}
