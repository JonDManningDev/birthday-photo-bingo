import positions from '../../../board-lines.json'
import type { LineKey } from '../score'

export function describeLine(key: LineKey) {
  const spaces = positions[key]
  if (key === 'diagonal_down') return {key, spaces, path: 'M2 2L14 14', en: 'falling diagonal', es: 'diagonal descendente'}
  if (key === 'diagonal_up') return {key, spaces, path: 'M2 14L14 2', en: 'rising diagonal', es: 'diagonal ascendente'}
  const [direction, number] = key.split('_')
  return direction === 'row'
    ? {key, spaces, path: 'M1 8H15', en: 'row ' + number, es: 'fila ' + number}
    : {key, spaces, path: 'M8 1V15', en: 'column ' + number, es: 'columna ' + number}
}
