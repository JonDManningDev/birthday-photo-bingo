import type positions from '../../board-lines.json'

export type LineKey = keyof typeof positions

export interface ScoreTotals {
  bingoCount: number
  bonusPoints: number
  totalPoints: number
}
