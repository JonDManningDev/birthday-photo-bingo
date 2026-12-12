import type { ReactNode } from 'react'
import { ChallengeArt } from './board/ChallengeArt'
import type { Language } from './team-access/language'
import { boardCopy } from './board/language'
import { RouteLink, useGameNavigation, type GameNavigation } from './navigation'
import { useBoardPage } from './board/Board'
import { Leaderboard } from './leaderboard/Leaderboard'
import { copy } from './team-access/language'
import accessStyles from './team-access/TeamAccess.module.css'
import { useGamePhase } from './team-access/useGamePhase'
import type { BoardSession, SessionContext } from './team-access/api'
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

export function NoBoardGame({gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  gameId: string, session: SessionContext, restoreSession: (session?: SessionContext) => void,
}) {
  const words = copy[language]
  const navigation = useGameNavigation()
  const waiting = session.game.phase === 'before_start'
  const standings = !waiting && navigation.route.leaderboard
  const {phase, observePhase, failed, retry} = useGamePhase({gameId, session, active: !standings, restoreSession})
  const footer = !waiting && <GameFooter language={language} teamName={session.team.displayName}
    navigation={navigation} homeLabel={words.statusLink} />
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={standings ? leaderboardCopy[language].title : waiting ? words.waiting : words.status}>
    {failed && <PhaseError language={language} retry={retry} />}
    {standings
      ? <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} observePhase={observePhase} />
      : <section className={accessStyles.panel}>
          <h2>{session.team.displayName}</h2>
          <p role="status">{waiting ? words.joined : boardCopy[language][phase]}</p>
          {!waiting && <p>{words.hostOnly}</p>}
        </section>}
  </GameShell>
}

export function JoinedGame({gameId, session, language, changeLanguage, restoreSession}: LanguageControls & {
  gameId: string, session: BoardSession, restoreSession: () => void,
}) {
  const navigation = useGameNavigation()
  const standings = navigation.route.leaderboard
  const {phase, observePhase, failed, retry} = useGamePhase({gameId, session, active: !standings, restoreSession})
  // Keep transfers, queued awards and selections alive across both destinations.
  const board = useBoardPage({gameId, session, language, restoreSession, navigation, active: !standings, phase, observePhase})
  const footer = <GameFooter language={language} teamName={session.team.displayName} navigation={navigation} />
  return <GameShell language={language} changeLanguage={changeLanguage} footer={footer}
    title={standings ? leaderboardCopy[language].title : board.title}>
    {failed && <PhaseError language={language} retry={retry} />}
    {standings
      ? <Leaderboard gameId={gameId} session={session} restoreSession={restoreSession} language={language} observePhase={observePhase} />
      : board.content}
    {board.celebration}
  </GameShell>
}

function PhaseError({language, retry}: {language: Language, retry: () => void}) {
  return <div role="alert">
    <p>{copy[language].unavailable}</p>
    <button onClick={retry}>{copy[language].retry}</button>
  </div>
}

function GameFooter({language, teamName, navigation, homeLabel}: {
  homeLabel?: string,
  language: Language, teamName: string, navigation: GameNavigation,
}) {
  const {route, boardHref, returnToBoard, open} = navigation
  return <>
    <RouteLink href={boardHref} navigate={returnToBoard} aria-current={route.leaderboard ? undefined : 'page'}>
      {homeLabel ?? boardCopy[language].boardLink}
    </RouteLink>
    <RouteLink href="#view=leaderboard" navigate={href => { if (!route.leaderboard) open(href) }}
      aria-current={route.leaderboard ? 'page' : undefined}>{leaderboardCopy[language].title}</RouteLink>
    <span title={teamName}>{teamName}</span>
  </>
}
