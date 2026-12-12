import {storeValue} from './storage'
import { useEffect, useState } from 'react'
import { CurrentGame, TeamAccess } from './team-access/TeamAccess'
import { initialLanguage } from './team-access/language'

export function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const gameId = new URLSearchParams(window.location.search).get('game')
  useEffect(() => { document.documentElement.lang = language }, [language])
  function changeLanguage() {
    const next = language === 'en' ? 'es' : 'en'
    setLanguage(next)
    storeValue('bingo.language', next)
  }
  return gameId === null
    ? <CurrentGame language={language} changeLanguage={changeLanguage} />
    : <TeamAccess key={gameId} gameId={gameId} language={language} changeLanguage={changeLanguage} />
}
