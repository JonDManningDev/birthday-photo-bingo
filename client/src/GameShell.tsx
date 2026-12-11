import type { ReactNode } from 'react'
import { ChallengeArt } from './board/ChallengeArt'
import type { Language } from './team-access/language'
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
