import {TeamInformation} from './team-access/TeamInformation'
import {HostDashboard} from './host-dashboard/HostDashboard'
import {GameReadiness} from './game-readiness/GameReadiness'
import {HostControls, type HostState} from './host-access/HostControls'
import {ShareGame} from './host-access/ShareGame'
import {hostCopy} from './host-access/language'
import { useCallback, type ReactNode } from 'react'
import { ChallengeArt } from './board/ChallengeArt'
import type { Language } from './team-access/language'
import { boardCopy } from './board/language'
import { RouteLink, useGameNavigation, type GameNavigation } from './navigation'
import { useBoardPage } from './board/Board'
import { Leaderboard } from './leaderboard/Leaderboard'
import { copy } from './team-access/language'
import accessStyles from './team-access/TeamAccess.module.css'
import { useGamePhase } from './team-access/useGamePhase'
import type { BoardSession, SessionContext, TeamSession } from './team-access/api'
import { leaderboardCopy } from './leaderboard/language'
import styles from './App.module.css'

export interface LanguageControls { language: Language, changeLanguage: () => void }

export function GameShell({language, changeLanguage, title, children, footer}: LanguageControls & {
  title: string, children: ReactNode, footer?: ReactNode,
}) {
  const next = language === 'es' ? 'en' : 'es'
  return <div className={styles.shell}>
    <header className={styles.header}>
      <div className={styles.top}>
        <span className={styles.brand}><ChallengeArt artworkKey="camera" />{language === 'es' ? 'BINGO DE FOTOS' : 'PHOTO BINGO'}</span>
        <button lang={next} onClick={changeLanguage}>{next === 'en' ? 'English' : 'Español'}</button>
      </div>
      <h1 className={/[^a-z0-9 !?.-]/i.test(title) ? 'accented-label' : undefined}>{title}</h1>
    </header>
    <main className={styles.main}>{children}</main>
    {footer && <footer className={styles.footer}>{footer}</footer>}
  </div>
}

function useGameView(session: TeamSession, host: HostState, language: Language, restoreSession: (session?: SessionContext) => void) {
  const {access, setAccess} = host
  const closeHost = useCallback(() => setAccess(null), [setAccess])
  const navigation = useGameNavigation(!!access)
  const waiting = session.game.phase === 'before_start'
  const standings = !waiting && navigation.route.leaderboard
  const showHost = session.team.isHostTeam && navigation.route.host
  const {phase, observePhase, failed, retry} = useGamePhase({
    gameId: session.game.id, session, active: !standings && !(showHost && access), restoreSession,
  })
  const scope = showHost && access
    ? {gameId: session.game.id, sessionId: session.sessionId, hostSessionId: access.hostSessionId}
    : null
  const view = scope && {scope, language, closeHost, restoreSession, phase, observePhase}
  const hostPage = showHost && <div key={access?.hostSessionId ?? 'sign-in'} className={styles.host}>
    {view && <ShareGame {...view} />}
    {view && waiting && <GameReadiness {...view} />}
    {view && !waiting && <HostDashboard {...view} hostTeamId={session.team.id} />}
    <HostControls host={host} session={session} restoreSession={restoreSession} language={language} />
  </div>
  return {navigation, hostPage, standings, waiting, phase, observePhase, failed, retry}
}

export function NoBoardGame({host, gameId, session, language, changeLanguage, restoreSession, notice, leftTeam}: LanguageControls & {
  leftTeam: () => void,
  notice?: ReactNode, host: HostState, gameId: string, session: TeamSession, restoreSession: (session?: SessionContext) => void,
}) {
  const words = copy[language]
  const lobbyTitle = session.team.isHostTeam ? words.hostWaiting : words.waiting
  const lobbyMessage = session.team.isHostTeam ? words.hostJoined : words.joined
  const {navigation, hostPage, standings, waiting, phase, observePhase, failed, retry} =
    useGameView(session, host, language, restoreSession)
  const footer = <GameFooter waiting={waiting} leftTeam={leftTeam} restoreSession={restoreSession} session={session} language={language}
    navigation={navigation} homeLabel={waiting ? hostCopy[language].lobby : words.statusLink} />
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={hostPage ? hostCopy[language].title : standings ? leaderboardCopy[language].title : waiting ? lobbyTitle : words.status}>
    {notice}
    {failed && <PhaseError language={language} retry={retry} />}
    {hostPage || (standings
      ? <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} observePhase={observePhase} />
      : <section className={accessStyles.panel}>
          <h2>{session.team.displayName}</h2>
          <p role="status">{waiting ? lobbyMessage : boardCopy[language][phase]}</p>
          {!waiting && <p>{words.hostOnly}</p>}
        </section>)}
  </GameShell>
}

export function JoinedGame({host, gameId, session, language, changeLanguage, restoreSession, notice, leftTeam}: LanguageControls & {
  leftTeam: () => void,
  notice?: ReactNode, host: HostState, gameId: string, session: BoardSession, restoreSession: () => void,
}) {
  const {navigation, hostPage, standings, phase, observePhase, failed, retry} =
    useGameView(session, host, language, restoreSession)
  // Keep transfers, queued awards and selections alive as the host moves between views.
  const board = useBoardPage({gameId, session, language, restoreSession, navigation, active: !standings && !hostPage, phase, observePhase})
  const footer = <GameFooter leftTeam={leftTeam} uploading={board.uploading} restoreSession={restoreSession}
    session={session} language={language} navigation={navigation} />
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={hostPage ? hostCopy[language].title : standings ? leaderboardCopy[language].title : board.title}>
    {notice}
    {failed && <PhaseError language={language} retry={retry} />}
    {hostPage || (standings
      ? <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} observePhase={observePhase} />
      : board.content)}
    {!hostPage && board.celebration}
  </GameShell>
}

function PhaseError({language, retry}: {language: Language, retry: () => void}) {
  return <div role="alert">
    <p>{copy[language].unavailable}</p>
    <button onClick={retry}>{copy[language].retry}</button>
  </div>
}

function GameFooter({session, waiting, language, navigation, homeLabel, restoreSession, leftTeam, uploading = false}: {
  leftTeam: () => void, uploading?: boolean,
  homeLabel?: string, restoreSession: () => void,
  session: TeamSession, waiting?: boolean, language: Language, navigation: GameNavigation,
}) {
  const {isHostTeam} = session.team
  const {route, boardHref, returnToBoard, open} = navigation
  return <>
    {(!waiting || isHostTeam) && <RouteLink href={boardHref} navigate={returnToBoard} aria-current={(!waiting && route.leaderboard) || (isHostTeam && route.host) ? undefined : 'page'}>
      {homeLabel ?? boardCopy[language].boardLink}
    </RouteLink>}
    {!waiting && <RouteLink href="#view=leaderboard" navigate={href => { if (!route.leaderboard) open(href) }}
      aria-current={route.leaderboard ? 'page' : undefined}>{leaderboardCopy[language].title}</RouteLink>}
    {isHostTeam && <RouteLink href="#view=host" navigate={href => { if (!route.host) open(href) }}
      aria-current={route.host ? 'page' : undefined}>{hostCopy[language].title}</RouteLink>}
    <TeamInformation session={session} language={language} restoreSession={restoreSession} leftTeam={leftTeam} uploading={uploading} />
  </>
}
