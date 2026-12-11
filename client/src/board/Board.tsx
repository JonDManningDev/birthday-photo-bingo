import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GameShell, type LanguageControls } from '../GameShell'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readBoard, type BoardSpace, type TeamBoard } from './api'
import { PhotoPreview } from './PhotoPreview'
import { boardCopy } from './language'
import { ChallengeArt } from './ChallengeArt'
import { PhotoPicker } from '../photo-uploads/PhotoPicker'
import { usePhotoUploads, type UploadState } from '../photo-uploads/usePhotoUploads'
import { uploadCopy } from '../photo-uploads/language'
import styles from './Board.module.css'

function currentRoute() {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  return {spaceId: hash.get('space'), picker: hash.get('view') === 'upload'}
}

export function Board({gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  gameId: string, session: SessionContext, restoreSession: () => void,
}) {
  const [board, setBoard] = useState<TeamBoard>()
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [route, setRoute] = useState(currentRoute)
  const [reading, setReading] = useState(false)
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const refreshBoard = useCallback(() => {
    if (document.visibilityState === 'visible') setReload(value => value + 1)
  }, [])
  const {uploads, submit, recoverBoard} = usePhotoUploads(gameId, session, restoreSession, refreshBoard)
  const cachedBoard = useRef<TeamBoard | undefined>(undefined)
  const lastSession = useRef<SessionContext | undefined>(undefined)
  const lastTile = useRef<string | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const words = boardCopy[language]
  const selected = board?.spaces.find(space => space.id === route.spaceId)
  const upload = selected && photoStatus(selected, uploads[selected.id])
  const eligible = selected?.challenge && !selected.currentPhotoVersionId && board?.phase !== 'before_start'
  const needsFile = upload === 'reselect' || upload === 'invalid' || upload === 'too_large' || upload === 'failed'
  const canPick = eligible && (!upload || needsFile)
  const showPicker = route.picker && canPick
  const uploadWords = uploadCopy[language]
  const complete = board?.spaces.filter(space => isComplete(space, uploads[space.id])).length ?? 0

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      setReading(true)
      try {
        const result = await readBoard(gameId, session, controller.signal, etag.current)
        if (controller.signal.aborted) return
        setFailed(false)
        if (result) {
          cachedBoard.current = result.board
          etag.current = result.etag
          setBoard(result.board)
        }
        if (cachedBoard.current && document.visibilityState === 'visible') {
          recoverBoard(cachedBoard.current, lastSession.current !== session)
          lastSession.current = session
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof TeamAccessError && ['session_expired', 'session_required', 'session_changed', 'board_forbidden'].includes(error.message)) {
          restoreSession()
        } else {
          setFailed(true)
        }
      } finally {
        if (!controller.signal.aborted) setReading(false)
      }
    }
    void refresh()
    return () => controller.abort()
  }, [gameId, session, restoreSession, reload, recoverBoard])

  const pendingPreview = board?.spaces.some(space => space.processingStatus === 'pending' ||
    (!space.currentPhotoVersionId && ['processing', 'after_end', 'occupied'].includes(uploads[space.id] ?? '')))
  useEffect(() => {
    if (!visible || !pendingPreview || reading) return
    const timer = window.setTimeout(refreshBoard, 3000)
    return () => window.clearTimeout(timer)
  }, [visible, pendingPreview, reading, refreshBoard])

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    const followHistory = () => setRoute(currentRoute())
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
  }, [selectedId, showPicker])

  function openSpace(space: BoardSpace) {
    window.history.pushState({fromBoard: true}, '', '#space=' + encodeURIComponent(space.id))
    setRoute(currentRoute())
  }
  function closeDetail() {
    if (window.history.state?.fromDetail || route.picker) window.history.pushState(null, '', window.location.pathname + window.location.search)
    else if (window.history.state?.fromBoard) window.history.back()
    else window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setRoute({spaceId: null, picker: false})
  }
  function openPicker() {
    window.history.pushState({fromDetail: true}, '', '#space=' + encodeURIComponent(selected!.id) + '&view=upload')
    setRoute(currentRoute())
  }
  function closePicker() {
    if (window.history.state?.fromDetail) window.history.back()
    else window.history.replaceState(null, '', '#space=' + encodeURIComponent(selected!.id))
    setRoute({spaceId: selected!.id, picker: false})
  }

  const title = selected?.challenge?.title[language] ?? words.free
  return <GameShell language={language} changeLanguage={changeLanguage} title={showPicker ? uploadWords.title : selected ? words.detail : words.board}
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
        <BoardTile key={space.id} space={space} language={language} upload={photoStatus(space, uploads[space.id])} open={() => openSpace(space)} />,
      )}</div>
    </section>}
    {selected && showPicker && <PhotoPicker key={selected.id} language={language} title={title}
      back={closePicker} submit={file => {
        window.history.replaceState(window.history.state, '', '#space=' + encodeURIComponent(selected.id))
        setRoute(currentRoute())
        void submit(selected.id, file)
      }} />}
    {selected && !showPicker && <section className={styles.detail} aria-labelledby="challenge-title" onKeyDown={event => {
      if (event.key === 'Escape') closeDetail()
    }}>
      <div className={styles.detailTop}>
        <span className={styles.status}>{isComplete(selected, upload) ? '✓ ' + words.complete : words.incomplete}</span>
        <button ref={closeButton} aria-label={words.close} onClick={closeDetail}>×</button>
      </div>
      <h2 id="challenge-title" className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h2>
      <p>{selected.challenge?.description[language] ?? words.freeDescription}</p>
      {upload && <p role={needsFile ? 'alert' : 'status'}>{uploadWords[upload]}</p>}
      {selected.currentPhotoVersionId && <PhotoPreview key={selected.currentPhotoVersionId} gameId={gameId}
        boardId={session.boardId} versionId={selected.currentPhotoVersionId} status={selected.processingStatus}
        title={title} language={language} restoreSession={restoreSession} />}
      {eligible && upload === 'failed' && <button onClick={() => submit(selected.id)}>{uploadWords.retry}</button>}
      {canPick && <button onClick={openPicker}>{needsFile ? uploadWords.choose : uploadWords.upload}</button>}
      <button onClick={closeDetail}>{words.back}</button>
    </section>}
  </GameShell>
}

function photoStatus(space: BoardSpace, upload?: UploadState): UploadState | undefined {
  if (upload === 'occupied') return upload
  if (!space.currentPhotoVersionId) return upload
  if (space.isScoringEligible === false) return 'after_end'
  return space.processingStatus === 'pending' ? 'processing' : undefined
}

function isComplete(space: BoardSpace, upload?: UploadState) {
  return !space.challenge || !!space.currentPhotoVersionId || upload === 'occupied' || upload === 'processing' || upload === 'after_end'
}

function BoardTile({space, language, open, upload}: {
  space: BoardSpace, language: Language, open: () => void, upload: UploadState | undefined,
}) {
  const completed = isComplete(space, upload)
  const words = boardCopy[language]
  const title = space.challenge?.title[language] ?? words.free
  return <button id={'tile-' + space.id} className={styles.tile} data-complete={completed}
    aria-label={title + ', ' + (upload ? uploadCopy[language][upload] : completed ? words.complete : words.incomplete)} onClick={open}>
    <ChallengeArt artworkKey={space.challenge?.artworkKey ?? 'star'} className={styles.art} />
    <span>{title}</span>
    {upload && <small>{uploadCopy[language][upload]}</small>}
    {completed && !upload && <small>{words.complete}</small>}
    {completed && <span className={styles.mark} aria-hidden="true">✓</span>}
  </button>
}
