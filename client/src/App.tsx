import { useEffect, useState } from 'react'
import { TeamAccess } from './team-access/TeamAccess'
import { copy, initialLanguage, savePreference } from './team-access/language'
import styles from './App.module.css'

const localGame = '00000000-0000-4000-8000-000000000001'

export function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const gameId = new URLSearchParams(window.location.search).get('game') ?? localGame
  useEffect(() => { document.documentElement.lang = language }, [language])
  const next = language === 'es' ? 'en' : 'es'
  return <div className={styles.shell}>
    <header className={styles.header}>
      <button lang={next} onClick={() => { setLanguage(next); savePreference('bingo.language', next) }}>
        {next === 'en' ? 'English' : 'Español'}
      </button>
      <h1 className={language === 'es' ? styles.accented : undefined}>{copy[language].title}</h1>
    </header>
    <main className={styles.main}><TeamAccess key={gameId} gameId={gameId} language={language} /></main>
  </div>
}
