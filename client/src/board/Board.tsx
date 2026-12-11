import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GameShell, type LanguageControls } from '../GameShell'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readBoard, type BoardSpace, type TeamBoard } from './api'
import { boardCopy } from './language'
import { ChallengeArt } from './ChallengeArt'
import styles from './Board.module.css'

function currentSpaceId() {
  return new URLSearchParams(window.location.hash.slice(1)).get('space')
}

export function Board({gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  gameId: string, session: SessionContext, restoreSession: () => void,
}) {
  const [board, setBoard] = useState<TeamBoard>()
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [spaceId, setSpaceId] = useState(currentSpaceId)
  const lastTile = useRef<string | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const words = boardCopy[language]
  const selected = board?.spaces.find(space => space.id === spaceId)
  const complete = board?.spaces.filter(space => !space.challenge).length ?? 0

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const result = await readBoard(gameId, session, controller.signal, etag.current)
        if (controller.signal.aborted) return
        setFailed(false)
        if (result) {
          etag.current = result.etag
          setBoard(result.board)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_expired', 'session_required', 'session_changed', 'board_forbidden'].includes(error.message)) {
          restoreSession()
        } else {
          setFailed(true)
        }
      }
    }
    void refresh()
    return () => controller.abort()
  }, [gameId, session, restoreSession, reload])

  useEffect(() => {
    const followHistory = () => setSpaceId(currentSpaceId())
    window.addEventListener('hashchange', followHistory)
    return () => window.removeEventListener('hashchange', followHistory)
  }, [])

  const selectedId = selected?.id
  useLayoutEffect(() => {
    if (selectedId) {
      lastTile.current = selectedId
      closeButton.current?.focus()
    } else if (lastTile.current) {
      document.getElementById('tile-' + lastTile.current)?.focus()
      lastTile.current = null
    }
  }, [selectedId])

  function openSpace(space: BoardSpace) {
    window.history.pushState({fromBoard: true}, '', '#space=' + encodeURIComponent(space.id))
    setSpaceId(space.id)
  }
  function closeDetail() {
    if (window.history.state?.fromBoard) window.history.back()
    else window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setSpaceId(null)
  }

  const title = selected?.challenge?.title[language] ?? words.free
  return <GameShell language={language} changeLanguage={changeLanguage} title={selected ? words.detail : words.board}
    footer={<><button className={styles.boardLink} aria-current={selected ? undefined : 'page'} onClick={closeDetail}
      disabled={!selected}>{words.boardLink}</button><span>{session.team.displayName}</span></>}>
    {failed && <div role="alert"><p>{copy[language].unavailable}</p><button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button></div>}
    {!board && !failed && <p role="status">{copy[language].loading}</p>}
    {board && <section className={styles.board} hidden={!!selected} aria-label={words.board}>
      <div className={styles.summary}>
        <div><span>{words.progress(complete, board.spaces.length)}</span><span className={styles.phase}>{words[board.phase]}</span></div>
        <progress max={board.spaces.length || 16} value={complete} aria-label={words.progress(complete, board.spaces.length)} />
      </div>
      <div className={styles.grid}>{board.spaces.map(space =>
        <BoardTile key={space.id} space={space} language={language} open={() => openSpace(space)} />,
      )}</div>
    </section>}
    {selected && <section className={styles.detail} aria-labelledby="challenge-title" onKeyDown={event => {
      if (event.key === 'Escape') closeDetail()
    }}>
      <div className={styles.detailTop}>
        <span className={styles.status}>{selected.challenge ? words.incomplete : '✓ ' + words.complete}</span>
        <button ref={closeButton} aria-label={words.close} onClick={closeDetail}>×</button>
      </div>
      <h2 id="challenge-title" className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h2>
      <p>{selected.challenge?.description[language] ?? words.freeDescription}</p>
      <button onClick={closeDetail}>{words.back}</button>
    </section>}
  </GameShell>
}

function BoardTile({space, language, open}: {space: BoardSpace, language: Language, open: () => void}) {
  const words = boardCopy[language]
  const title = space.challenge?.title[language] ?? words.free
  return <button id={'tile-' + space.id} className={styles.tile} data-complete={!space.challenge}
    aria-label={title + ', ' + (space.challenge ? words.incomplete : words.complete)} onClick={open}>
    <ChallengeArt artworkKey={space.challenge?.artworkKey ?? 'star'} className={styles.art} />
    <span>{title}</span>
    {!space.challenge && <small>{words.complete}</small>}
    {!space.challenge && <span className={styles.mark} aria-hidden="true">✓</span>}
  </button>
}
