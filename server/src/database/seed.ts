import { issueBoard } from '../boards/service.js'
import { sql, type Kysely } from 'kysely'
import type { DB } from './types.js'
import { excludedGrandparents, fixtureCategories, fixtureChallenges, fixtureId, fixtureRandom, optionalBirthdayWish } from './fixture.js'

export async function seedLocalGame(db: Kysely<DB>) {
  const gameId = fixtureId(1)
  await db.transaction().execute(async tx => {
    const game = await tx.insertInto('games').values({
      id: gameId, name: 'Birthday Photo Bingo', started_at: sql<Date>`current_timestamp`,
    }).onConflict(c => c.column('id').doNothing()).returning('id').executeTakeFirst()
    await tx.insertInto('teams').values([
      { id: fixtureId(2), game_id: gameId, display_name: 'Birthday Crew', is_host_team: true },
      { id: fixtureId(3), game_id: gameId, display_name: 'Party Guests', is_host_team: false },
    ]).onConflict(c => c.doNothing()).execute()
    await tx.insertInto('categories').values(fixtureCategories).onConflict(c => c.doNothing()).execute()
    const newChallenges = await tx.insertInto('challenges').values(fixtureChallenges.map(c => c.library))
      .onConflict(c => c.doNothing()).returning('id').execute()
    const newIds = new Set(newChallenges.map(c => c.id))
    const assignments = fixtureChallenges.filter(c => newIds.has(c.library.id))
      .map(c => ({ challenge_id: c.library.id, category_id: c.categoryId }))
    if (assignments.length) await tx.insertInto('challenge_categories').values(assignments).execute()

    if (!game) return

    // Initialize the game's selections and chapter assignments from the stored library in one transaction.
    await tx.insertInto('game_challenge_exclusions').values({ game_id: gameId, challenge_id: excludedGrandparents }).execute()
    const copies = new Map(fixtureChallenges.map(c => [c.library.id, c.gameChallengeId]))
    const selections = await tx.selectFrom('challenges')
      .select(['id', 'title_en', 'title_es', 'description_en', 'description_es', 'artwork_key', 'default_required', 'is_guest_dependent'])
      .where('id', 'in', [...copies.keys()]).where('id', '!=', excludedGrandparents).where('is_active', '=', true).execute()
    if (!selections.length) return
    await tx.insertInto('game_challenges').values(selections.map(({ id, default_required, ...wording }) => ({
      ...wording, id: copies.get(id)!, game_id: gameId, challenge_id: id, is_required: default_required && id !== optionalBirthdayWish,
    }))).execute()
    const categories = await tx.selectFrom('categories as c')
      .innerJoin('challenge_categories as a', 'a.category_id', 'c.id')
      .innerJoin('game_challenges as g', 'g.challenge_id', 'a.challenge_id')
      .where('g.game_id', '=', gameId).distinct()
      .select(['c.id', 'c.name_en', 'c.name_es', 'c.default_chapter_order', 'c.host_intro_en', 'c.host_intro_es', 'c.team_intro_en', 'c.team_intro_es']).execute()
    if (categories.length) {
      await tx.insertInto('game_categories').values(categories.map(({ id, default_chapter_order, ...wording }) => ({
        ...wording, id, game_id: gameId, category_id: id, chapter_order: default_chapter_order,
      }))).execute()
    }
    await tx.insertInto('game_challenge_categories').columns(['game_challenge_id', 'game_category_id'])
      .expression(tx.selectFrom('challenge_categories as a')
        .innerJoin('game_challenges as g', 'g.challenge_id', 'a.challenge_id')
        .innerJoin('game_categories as c', 'c.category_id', 'a.category_id')
        .where('g.game_id', '=', gameId).where('c.game_id', '=', gameId)
        .select(['g.id as game_challenge_id', 'c.id as game_category_id'])).execute()
  })
  for (const teamKey of [2, 3]) {
    await issueBoard(db, fixtureId(teamKey), fixtureRandom(teamKey))
  }
}
