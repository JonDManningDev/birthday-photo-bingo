import type { ReactNode } from 'react'
import { ChallengeArt } from './board/ChallengeArt'
import type { Language } from './team-access/language'
import { boardCopy } from './board/language'
import { BoardRouteLink, type useBoardNavigation } from './board/navigation'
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

export function GameFooter({language, teamName, navigation}: {
  language: Language, teamName: string, navigation: ReturnType<typeof useBoardNavigation>,
}) {
  const {route, boardHref, returnToBoard, open} = navigation
  return <>
    <BoardRouteLink href={boardHref} navigate={returnToBoard} aria-current={route.leaderboard ? undefined : 'page'}>
      {boardCopy[language].boardLink}
    </BoardRouteLink>
    <BoardRouteLink href="#view=leaderboard" navigate={href => { if (!route.leaderboard) open(href) }}
      aria-current={route.leaderboard ? 'page' : undefined}>{leaderboardCopy[language].title}</BoardRouteLink>
    <span title={teamName}>{teamName}</span>
  </>
}
