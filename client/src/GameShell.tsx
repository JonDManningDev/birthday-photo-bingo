import {HostControls, type HostState} from './host-access/HostControls'
import {hostCopy} from './host-access/language'
import type { ReactNode } from 'react'
import { ChallengeArt } from './board/ChallengeArt'
import type { Language } from './team-access/language'
import { boardCopy } from './board/language'
import { RouteLink, useGameNavigation, type GameNavigation } from './navigation'
import { useBoardPage } from './board/Board'
import { Leaderboard } from './leaderboard/Leaderboard'
import type { BoardSession } from './team-access/api'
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

export function JoinedGame({host, gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  host: HostState, gameId: string, session: BoardSession, restoreSession: () => void,
}) {
  const navigation = useGameNavigation(!!host.access)
  const showHost = session.team.isHostTeam && navigation.route.host
  const standings = navigation.route.leaderboard
  // Keep transfers, queued awards and selections alive across both destinations.
  const board = useBoardPage({gameId, session, language, restoreSession, navigation, active: !standings && !showHost})
  const footer = <GameFooter isHostTeam={session.team.isHostTeam} language={language} teamName={session.team.displayName} navigation={navigation} />
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={showHost ? hostCopy[language].title : standings ? leaderboardCopy[language].title : board.title}>
    {showHost ? <HostControls key={host.access?.expiresAt ?? 'sign-in'} host={host} session={session}
        restoreSession={restoreSession} language={language} /> : standings
      ? <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} />
      : board.content}
    {!showHost && board.celebration}
  </GameShell>
}

function HostLink({language, navigation}: {language: Language, navigation: GameNavigation}) {
  return <RouteLink href="#view=host" navigate={href => { if (!navigation.route.host) navigation.open(href) }}
    aria-current={navigation.route.host ? 'page' : undefined}>{hostCopy[language].title}</RouteLink>
}

function GameFooter({isHostTeam, language, teamName, navigation}: {
  isHostTeam: boolean, language: Language, teamName: string, navigation: GameNavigation,
}) {
  const {route, boardHref, returnToBoard, open} = navigation
  return <>
    <RouteLink href={boardHref} navigate={returnToBoard} aria-current={route.leaderboard || (isHostTeam && route.host) ? undefined : 'page'}>
      {boardCopy[language].boardLink}
    </RouteLink>
    <RouteLink href="#view=leaderboard" navigate={href => { if (!route.leaderboard) open(href) }}
      aria-current={route.leaderboard ? 'page' : undefined}>{leaderboardCopy[language].title}</RouteLink>
    {isHostTeam && <HostLink language={language} navigation={navigation} />}
    <span title={teamName}>{teamName}</span>
  </>
}
