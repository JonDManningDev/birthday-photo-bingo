import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GameShell, GameFooter, type LanguageControls } from '../GameShell'
import { Leaderboard } from '../leaderboard/Leaderboard'
import { leaderboardCopy } from '../leaderboard/language'
import { TeamAccessError, type SessionContext } from '../team-access/api'
import { copy, type Language } from '../team-access/language'
import { readBoard, type BoardSpace, type TeamBoard } from './api'
import { PhotoPreview } from './PhotoPreview'
import { boardCopy } from './language'
import { ChallengeArt } from './ChallengeArt'
import { boardLines } from '../../../server/src/boards/geometry'
import type { SubmissionScore } from '../photo-uploads/api'
import { PhotoPicker } from '../photo-uploads/PhotoPicker'
import { Celebration } from '../photo-uploads/Celebration'
import { usePhotoUploads, type UploadState } from '../photo-uploads/usePhotoUploads'
import { uploadCopy } from '../photo-uploads/language'
import {BoardRouteLink, detailHref, useBoardNavigation} from './navigation'
import styles from './Board.module.css'

export function Board({gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  gameId: string, session: SessionContext, restoreSession: () => void,
}) {
  const [board, setBoard] = useState<TeamBoard>()
  const [drafts, setDrafts] = useState<Record<string, File | undefined>>({})
  const etag = useRef<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const navigation = useBoardNavigation()
  const {route, boardHref, open, returnToBoard, returnToDetail} = navigation
  const [reading, setReading] = useState(false)
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const refreshBoard = useCallback((score?: SubmissionScore | null) => {
    if (score) setBoard(current => {
      // Awards only accumulate during play. A recovered receipt can predate a newer read.
      if (!current || current.score.bingoCount >= score.bingoCount) return current
      const lines = boardLines.filter(line => score.lineKeys.includes(line.key))
      return {
        ...current,
        score: {
          bingoCount: score.bingoCount, bonusPoints: score.bonusPoints, totalPoints: score.totalPoints,
          lineKeys: [...current.score.lineKeys, ...score.lineKeys],
        },
        spaces: current.spaces.map(space => ({
          ...space,
          bingoLineKeys: [...space.bingoLineKeys, ...lines.filter(line => line.positions.includes(space.position)).map(line => line.key)],
        })),
      }
    })
    if (document.visibilityState === 'visible') setReload(value => value + 1)
  }, [])
  const {uploads, submit, recoverBoard, award, dismissAward} = usePhotoUploads(gameId, session, restoreSession, refreshBoard)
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

  const away = route.leaderboard || !!route.spaceId
  const wasAway = useRef(away)
  useEffect(() => {
    if (wasAway.current && !away) refreshBoard()
    wasAway.current = away
  }, [away, refreshBoard])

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

  const selectedId = selected?.id
  useLayoutEffect(() => {
    if (route.leaderboard) return
    if (selectedId) {
      lastTile.current = selectedId
      closeButton.current?.focus()
    } else if (lastTile.current) {
      document.getElementById('tile-' + lastTile.current)?.focus()
      lastTile.current = null
    }
  }, [selectedId, showPicker, route.leaderboard])

  const footer = <GameFooter language={language} teamName={session.team.displayName} navigation={navigation} />
  const celebration = award && <Celebration key={award.eventId} score={award} language={language} dismiss={dismissAward} />
  if (route.leaderboard) return <GameShell language={language} changeLanguage={changeLanguage}
    title={leaderboardCopy[language].title} footer={footer}>
    <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} />
    {celebration}
  </GameShell>

  const title = selected?.challenge?.title[language] ?? words.free
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={showPicker ? uploadWords.title : selected ? words.detail : words.board}>
    {failed && <div role="alert"><p>{copy[language].unavailable}</p><button onClick={() => setReload(value => value + 1)}>{copy[language].retry}</button></div>}
    {!board && !failed && <p role="status">{copy[language].loading}</p>}
    {board && <section className={styles.board} hidden={!!selected} aria-label={words.board}>
      <div className={styles.summary}>
        <div className={styles.score}>
          <span>{words.bingos(board.score.bingoCount)}</span>
          <span>{words.points(board.score.totalPoints)}</span>
        </div>
        {board.openingScore && <p className={styles.opening}>
          {words.opening(words.bingos(board.openingScore.bingoCount), board.openingScore.bonusPoints)}
        </p>}
        <div><span>{words.progress(complete, board.spaces.length)}</span><span className={styles.phase}>{words[board.phase]}</span></div>
        <progress max={board.spaces.length || 16} value={complete} aria-label={words.progress(complete, board.spaces.length)} />
      </div>
      <div className={styles.grid}>{board.spaces.map(space =>
        <BoardTile key={space.id} space={space} language={language} upload={photoStatus(space, uploads[space.id])} open={open} />,
      )}</div>
    </section>}
    {selected && showPicker && <PhotoPicker key={selected.id} language={language} title={title}
      file={drafts[selected.id]} setFile={file => setDrafts(current => ({...current, [selected.id]: file}))}
      detailHref={detailHref(selected.id)} back={returnToDetail} submit={file => {
        setDrafts(current => ({...current, [selected.id]: undefined}))
        returnToDetail()
        void submit(selected.id, file)
      }} />}
    {selected && !showPicker && <section className={styles.detail} aria-labelledby="challenge-title" onKeyDown={event => {
      if (event.key === 'Escape') returnToBoard()
    }}>
      <div className={styles.detailTop}>
        <span className={styles.status}>{isComplete(selected, upload) ? '✓ ' + words.complete : words.incomplete}</span>
        <button ref={closeButton} aria-label={words.close} onClick={returnToBoard}>×</button>
      </div>
      <h2 id="challenge-title" className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h2>
      <p>{selected.challenge?.description[language] ?? words.freeDescription}</p>
      {upload && <p role={needsFile ? 'alert' : 'status'}>{uploadWords[upload]}</p>}
      {selected.currentPhotoVersionId && <PhotoPreview key={selected.currentPhotoVersionId} gameId={gameId}
        boardId={session.boardId} versionId={selected.currentPhotoVersionId} status={selected.processingStatus}
        title={title} language={language} restoreSession={restoreSession} />}
      {eligible && upload === 'failed' && <button onClick={() => submit(selected.id)}>{uploadWords.retry}</button>}
      {canPick && <BoardRouteLink href={detailHref(selected.id) + '&view=upload'} navigate={open}>{needsFile ? uploadWords.choose : uploadWords.upload}</BoardRouteLink>}
      <BoardRouteLink href={boardHref} navigate={returnToBoard}>{words.back}</BoardRouteLink>
    </section>}
    {celebration}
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
  space: BoardSpace, language: Language, open: (href: string) => void, upload: UploadState | undefined,
}) {
  const completed = isComplete(space, upload)
  const words = boardCopy[language]
  const title = space.challenge?.title[language] ?? words.free
  const lines = space.bingoLineKeys
  const label = [title, upload ? uploadCopy[language][upload] : completed ? words.complete : words.incomplete]
  if (lines.length) label.push('Bingo', ...lines.map(words.lineName))
  return <BoardRouteLink href={detailHref(space.id)} id={'tile-' + space.id} className={styles.tile} data-complete={completed}
    data-bingo={lines.length > 0} aria-label={label.join(', ')} navigate={open}>
    {lines.length > 0 && <svg className={styles.lineMark} viewBox="0 0 16 16" aria-hidden="true">
      {lines.map(key => <path key={key} d={key.startsWith('row_') ? 'M1 8H15' : key.startsWith('column_') ? 'M8 1V15'
        : key === 'diagonal_up' ? 'M2 14L14 2' : 'M2 2L14 14'} />)}
    </svg>}
    <ChallengeArt artworkKey={space.challenge?.artworkKey ?? 'star'} className={styles.art} />
    <span>{title}</span>
    {upload && <small>{uploadCopy[language][upload]}</small>}
    {completed && !upload && <small>{words.complete}</small>}
    {completed && <span className={styles.mark} aria-hidden="true">✓</span>}
  </BoardRouteLink>
}
