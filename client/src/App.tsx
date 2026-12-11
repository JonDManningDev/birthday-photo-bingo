import {storeValue} from './storage'
import { useEffect, useState } from 'react'
import { TeamAccess } from './team-access/TeamAccess'
import { initialLanguage } from './team-access/language'

const localGame = '00000000-0000-4000-8000-000000000001'

export function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const gameId = new URLSearchParams(window.location.search).get('game') ?? localGame
  useEffect(() => { document.documentElement.lang = language }, [language])
  return <TeamAccess key={gameId} gameId={gameId} language={language} changeLanguage={() => {
    const next = language === 'en' ? 'es' : 'en'
    setLanguage(next)
    storeValue('bingo.language', next)
  }} />
}
