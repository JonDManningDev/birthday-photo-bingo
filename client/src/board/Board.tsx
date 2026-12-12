import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TeamAccessError, type BoardSession, type Phase } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readBoard, type BoardSpace, type TeamBoard } from './api'
import { PhotoPreview } from './PhotoPreview'
import { boardCopy } from './language'
import { ChallengeArt } from './ChallengeArt'
import { describeLine } from './lines'
import type { SubmissionScore } from '../photo-uploads/api'
import { PhotoPicker } from '../photo-uploads/PhotoPicker'
import { Celebration } from '../photo-uploads/Celebration'
import { usePhotoUploads, type UploadState } from '../photo-uploads/usePhotoUploads'
import { uploadCopy } from '../photo-uploads/language'
import {RouteLink, detailHref, uploadHref, type GameNavigation} from '../navigation'
import styles from './Board.module.css'

export function useBoardPage({gameId, session, language, restoreSession, navigation, active, phase, observePhase}: {
  phase: Phase, observePhase: (current: Phase) => void,
  language: Language, navigation: GameNavigation, active: boolean,
  gameId: string, session: BoardSession, restoreSession: () => void,
}) {
  const [board, setBoard] = useState<TeamBoard>()
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const {route, open, returnToBoard, returnToDetail} = navigation
  const [reading, setReading] = useState(false)
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const refreshBoard = useCallback((score?: SubmissionScore | null) => {
    if (score) setBoard(current => {
      // Awards only accumulate during play. A recovered receipt can predate a newer read.
      if (!current || current.score.bingoCount >= score.bingoCount) return current
      const lines = score.lineKeys.map(describeLine)
      return {
        ...current,
        score: {
          bingoCount: score.bingoCount, bonusPoints: score.bonusPoints, totalPoints: score.totalPoints,
          lineKeys: [...current.score.lineKeys, ...score.lineKeys],
        },
        spaces: current.spaces.map(space => ({
          ...space,
          bingoLineKeys: [...space.bingoLineKeys, ...lines.filter(line => line.spaces.includes(space.position)).map(line => line.key)],
        })),
      }
    })
    if (document.visibilityState === 'visible') setReload(value => value + 1)
  }, [])
  const {warn, drafts, select, uploadDraft, uploads, submit, recoverBoard, award, dismissAward} = usePhotoUploads(gameId, session, restoreSession, refreshBoard)
  const cachedBoard = useRef<TeamBoard | undefined>(undefined)
  const lastSession = useRef<BoardSession | undefined>(undefined)
  const lastTile = useRef<string | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const words = boardCopy[language]
  const selected = board?.spaces.find(space => space.id === route.spaceId)
  function statusFor(space: BoardSpace) {
    const state = drafts[space.id]?.state
    if (state === 'queued') return photoStatus(space, 'preparing')
    if (state === 'invalid' || state === 'decoder') return photoStatus(space, state)
    return photoStatus(space, uploads[space.id])
  }
  const draft = selected && drafts[selected.id]
  const upload = selected && statusFor(selected)
  const eligible = selected?.challenge && !selected.currentPhotoVersionId && board?.phase !== 'before_start'
  const needsFile = upload === 'decoder' || upload === 'reselect' || upload === 'invalid' || upload === 'too_large' || upload === 'failed'
  const canPick = eligible && (!upload || needsFile || upload === 'preparing')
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
          observePhase(result.board.phase)
        }
        if (cachedBoard.current && document.visibilityState === 'visible') {
          await recoverBoard(cachedBoard.current, lastSession.current !== session, controller.signal)
          if (controller.signal.aborted) return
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
  }, [gameId, session, restoreSession, reload, recoverBoard, observePhase])

  const away = !active || !!route.spaceId
  const wasAway = useRef(away)
  useEffect(() => {
    if (wasAway.current && !away) refreshBoard()
    wasAway.current = away
  }, [away, refreshBoard])

  const pendingSubmission = board?.spaces.some(space => drafts[space.id]?.state === 'queued' ||
    space.processingStatus === 'pending' ||
    (!space.currentPhotoVersionId && ['processing', 'after_end', 'occupied'].includes(uploads[space.id] ?? '')))
  useEffect(() => {
    if (!visible || !pendingSubmission || reading) return
    const timer = window.setTimeout(refreshBoard, 3000)
    return () => window.clearTimeout(timer)
  }, [visible, pendingSubmission, reading, refreshBoard])

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const selectedId = selected?.id
  useLayoutEffect(() => {
    if (!active) return
    if (selectedId) {
      lastTile.current = selectedId
      closeButton.current?.focus()
    } else if (lastTile.current) {
      document.getElementById('tile-' + lastTile.current)?.focus()
      lastTile.current = null
    }
  }, [selectedId, showPicker, active])

  const celebration = award && <Celebration key={award.score.eventId} score={award.score} language={language}
    eventKey={award.eventKey} presented={award.presented} dismiss={dismissAward} />
  const title = selected?.challenge?.title[language] ?? words.free
  const uploading = Object.values(uploads).includes('uploading')
  const content = <>
    {failed && <div role="alert"><p>{copy[language].unavailable}</p><button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button></div>}
    {!board && !failed && <p role="status">{copy[language].loading}</p>}
    {phase === 'ended' && <p role="status">{words.cutoff}</p>}
    {board && <section className={styles.board} hidden={!!selected} aria-label={words.board}>
      <div className={styles.summary}>
        <div className={styles.score}>
          <span>{words.bingos(board.score.bingoCount)}</span>
          <span>{words.points(board.score.totalPoints)}</span>
        </div>
        {board.openingScore && <p className={styles.opening}>
          {words.opening(words.bingos(board.openingScore.bingoCount), board.openingScore.bonusPoints)}
        </p>}
        <div><span>{words.progress(complete, board.spaces.length)}</span><span className={styles.phase}>{words[phase === 'ended' ? phase : board.phase]}</span></div>
        <progress max={board.spaces.length || 16} value={complete} aria-label={words.progress(complete, board.spaces.length)} />
      </div>
      <div className={styles.grid}>{board.spaces.map(space =>
        <BoardTile key={space.id} space={space} language={language} upload={statusFor(space)}
          hasDraft={!!drafts[space.id]} open={open} />,
      )}</div>
    </section>}
    {selected && showPicker && <PhotoPicker key={selected.id} language={language} title={title}
      draft={draft} setFile={file => void select(selected.id, file)}
      detailHref={detailHref(selected.id)} back={returnToDetail} close={returnToBoard} submit={() => {
        if (uploadDraft(selected.id)) returnToDetail()
      }} />}
    {selected && !showPicker && <section className={styles.detail} aria-labelledby="challenge-title" onKeyDown={event => {
      if (event.key === 'Escape') returnToBoard()
    }}>
      <div className={styles.detailTop}>
        <span className={styles.status}>{isComplete(selected, upload) ? '✓ ' + words.complete : words.incomplete}</span>
        <button className="tertiary close-action" ref={closeButton} aria-label={words.close} onClick={returnToBoard}>×</button>
      </div>
      <h2 id="challenge-title" className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h2>
      <p>{selected.challenge?.description[language] ?? words.freeDescription}</p>
      {upload && <p role={needsFile ? 'alert' : 'status'}>{uploadWords[upload]}</p>}
      {selected.currentPhotoVersionId && <PhotoPreview key={selected.currentPhotoVersionId} gameId={gameId}
        boardId={session.boardId} versionId={selected.currentPhotoVersionId} status={selected.processingStatus}
        galleryAvailable={selected.galleryAvailable} title={title} language={language} restoreSession={restoreSession} />}
      {eligible && draft?.state === 'decoder' && <button onClick={() => uploadDraft(selected.id)}>
        {draft.requested ? uploadWords.retry : uploadWords.retryPreparation}
      </button>}
      {eligible && upload === 'failed' && <button onClick={() => submit(selected.id)}>{uploadWords.retry}</button>}
      {canPick && <RouteLink href={uploadHref(selected.id)} navigate={open}>{needsFile || upload === 'preparing' ? uploadWords.choose : uploadWords.upload}</RouteLink>}
    </section>}
    <div aria-live="polite" aria-atomic="true" className={styles.recovery}
      data-message={uploading || warn ? uploadWords.memoryOnly : undefined}>
      {warn && <span>{uploadWords.memoryOnly}</span>}
    </div>
  </>
  return {title: showPicker ? uploadWords.title : selected ? words.detail : words.board, content, celebration, uploading}
}

function photoStatus(space: BoardSpace, upload?: UploadState): UploadState | undefined {
  if (upload === 'occupied') return upload
  if (!space.currentPhotoVersionId) return upload
  if (space.isScoringEligible === false) return 'after_end'
  return !space.galleryAvailable && space.processingStatus === 'pending' ? 'processing' : undefined
}

function isComplete(space: BoardSpace, upload?: UploadState) {
  return !space.challenge || !!space.currentPhotoVersionId || upload === 'occupied' || upload === 'processing' || upload === 'after_end'
}

function BoardTile({space, language, open, upload, hasDraft}: {
  space: BoardSpace, language: Language, open: (href: string) => void, upload: UploadState | undefined, hasDraft: boolean,
}) {
  const completed = isComplete(space, upload)
  const words = boardCopy[language]
  const title = space.challenge?.title[language] ?? words.free
  const lines = space.bingoLineKeys.map(describeLine)
  const label = [title, upload ? uploadCopy[language][upload] : completed ? words.complete : words.incomplete]
  if (lines.length) label.push('Bingo', ...lines.map(line => line[language]))
  const href = hasDraft && !completed ? uploadHref(space.id) : detailHref(space.id)
  return <RouteLink href={href} id={'tile-' + space.id} className={styles.tile} data-complete={completed}
    data-bingo={lines.length > 0} aria-label={label.join(', ')} navigate={open}>
    {lines.length > 0 && <svg className={styles.lineMark} viewBox="0 0 16 16" aria-hidden="true">
      {lines.map(line => <path key={line.key} d={line.path} />)}
    </svg>}
    <ChallengeArt artworkKey={space.challenge?.artworkKey ?? 'star'} className={styles.art} />
    <span>{title}</span>
    {upload && <small>{uploadCopy[language][upload]}</small>}
    {completed && !upload && <small>{words.complete}</small>}
    {completed && <span className={styles.mark} aria-hidden="true">✓</span>}
  </RouteLink>
}
