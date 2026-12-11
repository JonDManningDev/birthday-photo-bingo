import type { Kysely } from 'kysely'
import type { DB } from '../database/types.js'
import { boardLines } from '../boards/geometry.js'

// Call after taking the game row lock to keep sequence assignment and bonus decisions in the same order.
export async function nextSequenceNumber(tx: Kysely<DB>, gameId: string) {
  const latest = await tx.selectFrom('scoring_events').where('game_id', '=', gameId)
    .select('sequence_number').orderBy('sequence_number', 'desc').limit(1).executeTakeFirst()
  return (latest?.sequence_number ?? 0) + 1
}

export async function claimedMilestones(tx: Kysely<DB>, gameId: string) {
  const awards = await tx.selectFrom('scoring_events as e')
    .innerJoin('milestone_bonuses as m', 'm.scoring_event_id', 'e.id')
    .where('e.game_id', '=', gameId).select('m.bingo_count').execute()
  return new Set(awards.map(award => award.bingo_count))
}

export function scorePlay(completed: ReadonlySet<number>, previousLines: ReadonlySet<string>, claimedMilestones: ReadonlySet<number>) {
  const lineKeys = boardLines
    .filter(line => !previousLines.has(line.key) && line.positions.every(position => completed.has(position)))
    .map(line => line.key)
  const milestones = lineKeys.map((_, index) => previousLines.size + index + 1)
    .filter(count => !claimedMilestones.has(count))
  return {lineKeys, milestones}
}

export async function insertAwards(tx: Kysely<DB>, eventId: string, {lineKeys, milestones}: ReturnType<typeof scorePlay>) {
  if (lineKeys.length) {
    await tx.insertInto('bingo_lines').values(lineKeys.map(line_key => ({scoring_event_id: eventId, line_key}))).execute()
  }
  if (milestones.length) {
    await tx.insertInto('milestone_bonuses').values(milestones.map(bingo_count => ({scoring_event_id: eventId, bingo_count}))).execute()
  }
}
