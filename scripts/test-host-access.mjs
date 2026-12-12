import {setTimeout as delay} from 'node:timers/promises'
import {sql} from 'kysely'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {test} from 'node:test'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {fixtureId} from '../server/src/database/fixture.ts'
import {setupHostCredentials} from '../server/src/host-access/service.ts'
import {disposableProject} from './disposable-project.mts'

test('host access belongs to one phone in one game', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db)
  t.after(async () => { await app.close(); await db.destroy() })
  const gameId = fixtureId(1)
  const base = '/api/games/' + gameId
  const password = randomBytes(24).toString('base64url')
  const code = await setupHostCredentials(db, gameId, password)
  assert.ok(/^[a-zA-Z0-9_-]{32,}$/.test(code))
  run('local:seed')
  assert.ok(await setupHostCredentials(db, gameId, randomBytes(24).toString('hex')) === null)

  const pins = settings('team-pins.env')
  async function join(teamId = fixtureId(2), pin = pins.BIRTHDAY_CREW_PIN) {
    const result = await app.inject({method: 'POST', url: base + '/teams/' + teamId + '/join', payload: {pin}})
    assert.equal(result.statusCode, 200)
    return {cookie: result.headers['set-cookie'].split(';')[0], session: result.json()}
  }
  const first = await join()
  const signIn = (cookie, payload = {password}) => app.inject({
    method: 'POST', url: base + '/host/session', headers: {cookie}, payload,
  })
  const restore = async (cookie, path = base) => (await app.inject({url: path + '/session', headers: {cookie}})).json()
  const firstSignIn = await signIn(first.cookie)
  assert.equal(firstSignIn.statusCode, 200)
  const hostCookie = firstSignIn.headers['set-cookie']
  assert.ok(/^__Host-bingo_host_session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/.test(hostCookie))
  const both = first.cookie + '; ' + hostCookie.split(';')[0]
  const {expiresAt} = firstSignIn.json().hostAccess
  assert.ok(Math.abs(Date.parse(expiresAt) - Date.now() - 28_800_000) < 10_000)
  assert.deepEqual(await restore(both), {...first.session, hostAccess: {expiresAt}})
  assert.deepEqual(await restore(first.cookie), first.session)

  const signOut = (cookie, path = base) => app.inject({
    method: 'DELETE', url: path + '/host/session', headers: {cookie, 'if-none-match': '*'},
  })
  const second = await join()
  const secondSignIn = await signIn(second.cookie)
  assert.equal(secondSignIn.statusCode, 200)
  let otherPhone = second.cookie + '; ' + secondSignIn.headers['set-cookie'].split(';')[0]
  const mismatched = second.cookie + '; ' + hostCookie.split(';')[0]
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  assert.equal((await signIn(guest.cookie)).statusCode, 403)
  assert.equal((await signIn(first.cookie, {password, isHostTeam: true})).statusCode, 400)
  for (const denied of [guest.cookie, first.cookie, mismatched]) {
    assert.equal((await signOut(denied)).statusCode, 403)
    assert.equal((await restore(denied)).hostAccess, null)
  }
  assert.equal((await signOut(hostCookie.split(';')[0])).statusCode, 401)
  const link = run('local:prepare', 'pipe').toString()
  const otherGame = link.match(/\?game=([0-9a-f-]{36})/)?.[1]
  assert.ok(otherGame)
  assert.equal((await signOut(both, '/api/games/' + otherGame)).statusCode, 401)
  assert.deepEqual(await restore(both), firstSignIn.json())
  const signedOut = await signOut(both)
  assert.equal(signedOut.statusCode, 200)
  assert.ok(signedOut.headers['set-cookie'].startsWith('__Host-bingo_host_session=;'))
  assert.ok(signedOut.headers['set-cookie'].includes('Max-Age=0'))
  assert.deepEqual(signedOut.json(), first.session)
  assert.deepEqual(await restore(both), first.session)
  assert.equal((await signOut(both)).statusCode, 403)
  assert.deepEqual(await restore(otherPhone), secondSignIn.json())

  await t.test('signing in again on a phone replaces its previous token', async () => {
    const replacement = await signIn(second.cookie)
    assert.equal(replacement.statusCode, 200)
    assert.equal((await restore(otherPhone)).hostAccess, null)
    otherPhone = second.cookie + '; ' + replacement.headers['set-cookie'].split(';')[0]
    assert.deepEqual(await restore(otherPhone), replacement.json())
  })

  await t.test('loss of host designation, host expiry or parent expiry ends host access', async () => {
    await db.updateTable('teams').set({is_host_team: false}).where('id', '=', second.session.team.id).execute()
    assert.equal((await signOut(otherPhone)).statusCode, 403)
    assert.equal((await restore(otherPhone)).hostAccess, null)
    await db.updateTable('teams').set({is_host_team: true}).where('id', '=', second.session.team.id).execute()
    await db.updateTable('host_sessions').set({expires_at: new Date(0)}).where('team_session_id', '=', second.session.sessionId).execute()
    assert.equal((await signOut(otherPhone)).statusCode, 403)
    assert.deepEqual(await restore(otherPhone), second.session)
    const limit = new Date(Date.now() + 300_000)
    await db.updateTable('team_sessions').set({expires_at: limit}).where('id', '=', second.session.sessionId).execute()
    const capped = await signIn(second.cookie)
    assert.equal(capped.json().hostAccess.expiresAt, limit.toISOString())
    assert.ok(Number(capped.headers['set-cookie'].split('Max-Age=')[1]) <= 300)
    const cappedCookies = second.cookie + '; ' + capped.headers['set-cookie'].split(';')[0]
    await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', second.session.sessionId).execute()
    assert.equal((await signOut(cappedCookies)).statusCode, 401)
    assert.equal((await restore(cappedCookies)).code, 'session_expired')
  })

  await t.test('a team session revoked while sign-in waits cannot acquire host access', async () => {
    let signingIn
    await db.transaction().execute(async trx => {
      await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId).forUpdate().execute()
      signingIn = signIn(first.cookie).then(reply => reply)
      let waiting = false
      for (let i = 0; i < 250 && !waiting; i++) {
        await sql`select pg_stat_clear_snapshot()`.execute(trx)
        const blocked = await sql`select exists(select from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))) as waiting`.execute(trx)
        waiting = blocked.rows[0].waiting
        if (!waiting) await delay(20)
      }
      assert.ok(waiting)
      await trx.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', first.session.sessionId).execute()
    })
    const denied = await signingIn
    assert.equal(denied.statusCode, 401)
    assert.ok(!denied.headers['set-cookie'])
  })

  await t.test('simultaneous bad password attempts consume the same limit', async () => {
    const phone = await join()
    const attempts = await Promise.all(Array.from({length: 6}, () => signIn(phone.cookie, {password: 'incorrect'})))
    assert.equal(attempts.filter(reply => reply.json().code === 'invalid_password').length, 5)
    const limited = await signIn(phone.cookie)
    assert.equal(limited.statusCode, 429)
    assert.equal(limited.json().code, 'too_many_guesses')
    assert.ok(Number(limited.headers['retry-after']) > 0)
    assert.deepEqual(await restore(phone.cookie), phone.session)
  })
})
