import {useLayoutEffect, useRef} from 'react'
import {ordinal} from '../ordinal'
import {ChallengeArt} from '../board/ChallengeArt'
import type {Language} from '../team-access/language'
import type {SubmissionScore} from './api'
import styles from './Celebration.module.css'

const copy = {
  en: {
    title: (names: string, count: number) => names + (count === 1 ? ' bingo!' : ' bingos!'),
    lines: (count: number) => '+' + count + (count === 1 ? ' line point' : ' line points'),
    bonus: (names: string, count: number) => '+' + count + (count === 1 ? ' bonus point' : ' bonus points') +
      ' for reaching the ' + names + (count === 1 ? ' bingo' : ' bingos') + ' first',
    dismiss: 'Keep playing',
  },
  es: {
    title: (names: string) => '¡Bingo! ' + names,
    lines: (count: number) => '+' + count + (count === 1 ? ' punto por línea' : ' puntos por las líneas'),
    bonus: (names: string, count: number) => '+' + count + (count === 1 ? ' punto extra' : ' puntos extra') +
      ' por ser los primeros en lograr ' + (count === 1 ? 'el bingo ' : 'los bingos ') + names,
    dismiss: 'Seguir jugando',
  },
}

export function Celebration({score, language, presented, dismiss}: {
  score: SubmissionScore, language: Language, presented: () => void, dismiss: () => void,
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const popup = dialog.current!
    function present() {
      if (document.visibilityState !== 'visible' || popup.open) return
      popup.showModal()
      presented()
    }
    present()
    document.addEventListener('visibilitychange', present)
    return () => {
      document.removeEventListener('visibilitychange', present)
      popup.close()
    }
  }, [presented])
  const words = copy[language]
  const list = new Intl.ListFormat(language)
  const bingos = list.format(score.bingoCounts.map(ordinal[language]))
  const milestones = list.format(score.milestones.map(ordinal[language]))
  const lines = score.lineKeys.length
  const bonuses = score.milestones.length
  return <dialog ref={dialog} className={styles.popup} aria-labelledby="award-title" aria-describedby="award-points" onCancel={dismiss}>
    <ChallengeArt artworkKey="star" />
    <h2 id="award-title" className={language === 'es' ? 'accented-label' : undefined}>{words.title(bingos, lines)}</h2>
    <div id="award-points">
      <p>{words.lines(lines)}</p>
      {bonuses > 0 && <p>{words.bonus(milestones, bonuses)}</p>}
    </div>
    <button onClick={dismiss}>{words.dismiss}</button>
  </dialog>
}
