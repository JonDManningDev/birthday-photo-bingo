import { drawBoardSpaces, issueBoard, startGame } from '../boards/service.js'
import type { Kysely } from 'kysely'
import type { DB } from './types.js'
import { excludedGrandparents, fixtureCategories, fixtureChallenges, fixtureId, fixtureRandom, optionalBirthdayWish } from './fixture.js'
import { hashPin } from '../team-access/pin.js'

export async function prepareLocalGame(db: Kysely<DB>, pins: [string, string], gameId: string) {
  const fixture = gameId === fixtureId(1)
  const hashes = await Promise.all(pins.map(hashPin))
  await db.transaction().execute(async tx => {
    const game = await tx.insertInto('games').values({
      id: gameId, name: 'Birthday Photo Bingo',
    }).onConflict(c => c.column('id').doNothing()).returning('id').executeTakeFirst()
    if (!game && !fixture) return
    await tx.insertInto('teams').values([
      { id: fixture ? fixtureId(2) : undefined, game_id: gameId, display_name: 'Birthday Crew', is_host_team: true, pin_hash: hashes[0] },
      { id: fixture ? fixtureId(3) : undefined, game_id: gameId, display_name: 'Party Guests', is_host_team: false, pin_hash: hashes[1] },
    ]).onConflict(c => c.doNothing()).execute()
    // Upgraded teams start without a credential. A rerun must preserve a host's existing hash.
    if (!game) for (const [index, hash] of hashes.entries()) {
      await tx.updateTable('teams').set({ pin_hash: hash }).where('id', '=', fixtureId(index + 2))
        .where('pin_hash', 'is', null).execute()
    }
    await seedLibrary(tx)
    if (game) await copyPool(tx, gameId)
  })
}

export async function prepareCurrentGame(db: Kysely<DB>) {
  await db.transaction().execute(async tx => {
    const game = await tx.insertInto('games').values({
      name: 'Birthday Photo Bingo', is_current: true,
    }).onConflict(c => c.doNothing()).returning('id').executeTakeFirst()
    if (!game) return
    await seedLibrary(tx)
    const selected = await copyPool(tx, game.id)
    if (selected !== 16) throw new Error('Party setup requires 16 active challenges.')
  })
}

async function seedLibrary(tx: Kysely<DB>) {
  await tx.insertInto('categories').values(fixtureCategories).onConflict(c => c.doNothing()).execute()
  await tx.insertInto('challenges').values(fixtureChallenges.map(c => c.library))
    .onConflict(c => c.doNothing()).execute()
  // Some earlier games populated the library without its categories. Keep custom assignments.
  const assigned = await tx.selectFrom('challenge_categories').select('challenge_id')
    .where('challenge_id', 'in', fixtureChallenges.map(c => c.library.id)).distinct().execute()
  const categorized = new Set(assigned.map(row => row.challenge_id))
  const assignments = fixtureChallenges.filter(c => !categorized.has(c.library.id))
    .map(c => ({ challenge_id: c.library.id, category_id: c.categoryId }))
  if (assignments.length) await tx.insertInto('challenge_categories').values(assignments).onConflict(c => c.doNothing()).execute()
}

async function copyPool(tx: Kysely<DB>, gameId: string) {
  const fixture = gameId === fixtureId(1)
  // Initialize the game's selections and chapter assignments from the stored library in one transaction.
  await tx.insertInto('game_challenge_exclusions').values({ game_id: gameId, challenge_id: excludedGrandparents }).execute()
  const copies = new Map(fixtureChallenges.map(c => [c.library.id, c.gameChallengeId]))
  const selections = await tx.selectFrom('challenges')
    .select(['id', 'title_en', 'title_es', 'description_en', 'description_es', 'artwork_key', 'default_required', 'is_guest_dependent'])
    .where('id', 'in', [...copies.keys()]).where('id', '!=', excludedGrandparents).where('is_active', '=', true).execute()
  if (!selections.length) return 0
  await tx.insertInto('game_challenges').values(selections.map(({ id, default_required, ...wording }) => ({
    ...wording, id: fixture ? copies.get(id)! : undefined, game_id: gameId, challenge_id: id, is_required: default_required && id !== optionalBirthdayWish,
  }))).execute()
  const categories = await tx.selectFrom('categories as c')
    .innerJoin('challenge_categories as a', 'a.category_id', 'c.id')
    .innerJoin('game_challenges as g', 'g.challenge_id', 'a.challenge_id')
    .where('g.game_id', '=', gameId).distinct()
    .select(['c.id', 'c.name_en', 'c.name_es', 'c.default_chapter_order', 'c.host_intro_en', 'c.host_intro_es', 'c.team_intro_en', 'c.team_intro_es']).execute()
  if (categories.length) {
    await tx.insertInto('game_categories').values(categories.map(({ id, default_chapter_order, ...wording }) => ({
      ...wording, id: fixture ? id : undefined, game_id: gameId, category_id: id, chapter_order: default_chapter_order,
    }))).execute()
  }
  await tx.insertInto('game_challenge_categories').columns(['game_challenge_id', 'game_category_id'])
    .expression(tx.selectFrom('challenge_categories as a')
      .innerJoin('game_challenges as g', 'g.challenge_id', 'a.challenge_id')
      .innerJoin('game_categories as c', 'c.category_id', 'a.category_id')
      .where('g.game_id', '=', gameId).where('c.game_id', '=', gameId)
      .select(['g.id as game_challenge_id', 'c.id as game_category_id'])).execute()
  return selections.length
}

export async function seedLocalGame(db: Kysely<DB>, pins: [string, string]) {
  const gameId = fixtureId(1)
  await prepareLocalGame(db, pins, gameId)
  for (const teamKey of [2, 3]) {
    const teamId = fixtureId(teamKey)
    const boardId = await issueBoard(db, teamId, fixtureRandom(teamKey), 'setup')
    const existing = await db.selectFrom('board_spaces').where('board_id', '=', boardId)
      .select(['position', 'game_challenge_id']).execute()
    if (existing.length === 16) continue

    const team = await db.selectFrom('teams').where('id', '=', teamId).select('game_id').executeTakeFirstOrThrow()
    const draw = await drawBoardSpaces(db, team.game_id, fixtureRandom(teamKey))
    const positions = new Set(existing.map(space => space.position))
    const missing = draw.filter(space => !positions.has(space.position))
    const available = new Set(draw.flatMap(space => space.game_challenge_id ?? []))
    for (const space of existing) {
      if (space.game_challenge_id) available.delete(space.game_challenge_id)
    }
    // Reserve each missing position's original draw when it is still available.
    for (const space of missing) {
      if (space.game_challenge_id && !available.delete(space.game_challenge_id)) space.game_challenge_id = null
    }
    const alternatives = available.values()
    await db.insertInto('board_spaces').values(missing.map(space => ({
      board_id: boardId, position: space.position,
      game_challenge_id: space.game_challenge_id ?? alternatives.next().value ?? null,
    }))).onConflict(c => c.columns(['board_id', 'position']).doNothing()).execute()
  }
  await startGame(db, gameId)
}
