import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {waitForBlockedRequest} from './wait-for-blocked-request.mjs'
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
  const {hostSessionId, expiresAt} = firstSignIn.json().hostAccess
  assert.ok(Math.abs(Date.parse(expiresAt) - Date.now() - 28_800_000) < 10_000)
  assert.deepEqual(await restore(both), {...first.session, hostAccess: {hostSessionId, expiresAt}})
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
  const invalid = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: both},
    payload: {sessionId: second.session.sessionId}})
  assert.equal(invalid.statusCode, 400)
  assert.equal(invalid.json().code, 'invalid_request')
  assert.ok(!invalid.headers['set-cookie'])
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
    const paths = ['readiness', 'dashboard', 'log']
    const read = (path, cookie, etag) => app.inject({url: base + '/host/' + path,
      headers: {cookie, ...(etag && {'if-none-match': etag})}})
    const previous = await Promise.all(paths.map(path => read(path, cappedCookies)))
    const renewed = await signIn(second.cookie)
    assert.equal(renewed.json().hostAccess.expiresAt, limit.toISOString())
    assert.ok(renewed.json().hostAccess.hostSessionId)
    assert.notEqual(renewed.json().hostAccess.hostSessionId, capped.json().hostAccess.hostSessionId)
    const current = second.cookie + '; ' + renewed.headers['set-cookie'].split(';')[0]
    for (const [index, path] of paths.entries()) {
      const tag = previous[index].headers.etag
      assert.ok(tag)
      assert.equal((await read(path, cappedCookies, tag)).statusCode, 403)
      const fresh = await read(path, current, tag)
      assert.equal(fresh.statusCode, 200)
      assert.equal(fresh.json().hostSessionId, renewed.json().hostAccess.hostSessionId)
      assert.notEqual(fresh.headers.etag, tag)
      assert.equal((await read(path, current, fresh.headers.etag)).statusCode, 304)
    }
    await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', second.session.sessionId).execute()
    assert.equal((await signOut(current)).statusCode, 401)
    assert.equal((await restore(current)).code, 'session_expired')
  })

  await t.test('a team session revoked while sign-in waits cannot acquire host access', async () => {
    let signingIn
    await db.transaction().execute(async trx => {
      await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId).forUpdate().execute()
      signingIn = signIn(first.cookie).then(reply => reply)
      await waitForBlockedRequest(trx)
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

const secret = () => randomBytes(24).toString('base64url')

// Simulate the private terminal only in the command process. Do not echo its output on failure.
async function hostCommand(env, gameId, password) {
  const tty = 'data:text/javascript,' + encodeURIComponent('process.stdin.isTTY = process.stdout.isTTY = true')
  const command = password ? 'local:host-setup' : 'local:host-regenerate'
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', command, '--', gameId], {
    env: {...env, NODE_OPTIONS: '--import=' + tty}, timeout: 30_000, windowsHide: true,
  })
  let output = ''
  let errors = ''
  child.stdout.on('data', data => {
    output += data
    if (password && output.endsWith('(hidden): ')) child.stdin.write(password + '\n')
  })
  child.stderr.on('data', data => { errors += data })
  const [status] = await once(child, 'close')
  assert.equal(status, 0)
  const code = output.trim().split(/\r?\n/).at(-1)
  assert.ok(/^[A-Za-z0-9_-]{32}$/.test(code))
  assert.ok(!errors.includes(code) && (!password || !output.includes(password) && !errors.includes(password)))
  return code
}

test('credential changes preserve team access and isolate games', async t => {
  const {env, run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services')
  run('local:migrate')
  run('local:seed')
  const db = connectDatabase(settings('services.env').DATABASE_URL)
  const app = createApp(db)
  t.after(async () => { await app.close(); await db.destroy() })
  const gameId = fixtureId(1)
  const base = '/api/games/' + gameId
  const password = secret()
  const code = await hostCommand(env, gameId, password)
  const pins = settings('team-pins.env')
  async function join(teamId = fixtureId(2), pin = pins.BIRTHDAY_CREW_PIN, game = base) {
    const result = await app.inject({method: 'POST', url: game + '/teams/' + teamId + '/join', payload: {pin}})
    assert.equal(result.statusCode, 200)
    return {cookie: result.headers['set-cookie'].split(';')[0], session: result.json()}
  }
  const post = (path, cookie, payload, game = base) => app.inject({
    method: 'POST', url: game + '/host/' + path, headers: {cookie}, payload,
  })
  const restore = async (cookie, game = base) => (await app.inject({url: game + '/session', headers: {cookie}})).json()
  const renewed = (phone, result) => {
    assert.equal(result.statusCode, 200)
    assert.ok(/^__Host-bingo_host_session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/.test(result.headers['set-cookie']))
    return phone.cookie + '; ' + result.headers['set-cookie'].split(';')[0]
  }
  const link = run('local:prepare', 'pipe').toString()
  const otherGame = link.match(/\?game=([0-9a-f-]{36})/)?.[1]
  assert.ok(otherGame)
  const other = '/api/games/' + otherGame
  const otherPassword = secret()
  await hostCommand(env, otherGame, otherPassword)
  const teams = (await app.inject({url: other + '/teams'})).json().teams
  const elsewhere = await join(teams.find(team => team.displayName === 'Birthday Crew').id,
    settings('team-pins-' + otherGame + '.env').BIRTHDAY_CREW_PIN, other)
  const unaffected = renewed(elsewhere, await post('session', elsewhere.cookie, {password: otherPassword}, other))
  const first = await join()
  const second = await join()
  const one = renewed(first, await post('session', first.cookie, {password}))
  const two = renewed(second, await post('session', second.cookie, {password}))
  const board = async () => (await app.inject({url: base + '/boards/' + first.session.boardId, headers: {cookie: first.cookie}})).json()
  const before = await board()
  assert.equal(before.spaces.length, 16)
  const next = secret()
  const change = (cookie, currentPassword = password, newPassword = next) =>
    post('password', cookie, {currentPassword, newPassword})
  assert.equal((await change(first.cookie)).statusCode, 403)
  assert.equal((await change(one, secret())).json().code, 'invalid_password')
  assert.equal((await change(one, password, '   ')).statusCode, 400)
  assert.ok((await restore(two)).hostAccess)
  const changed = await change(one)
  const fresh = renewed(first, changed)
  assert.deepEqual(await restore(fresh), changed.json())
  assert.ok(changed.json().hostAccess)
  assert.deepEqual(await restore(one), first.session)
  assert.deepEqual(await restore(two), second.session)
  assert.equal((await post('session', second.cookie, {password})).json().code, 'invalid_password')
  const signedIn = renewed(second, await post('session', second.cookie, {password: next}))
  assert.deepEqual(await board(), before)
  assert.ok((await restore(unaffected, other)).hostAccess)

  const recover = (cookie, recoveryCode = code, newPassword = secret()) =>
    post('recovery', cookie, {recoveryCode, newPassword})
  const guest = await join(fixtureId(3), pins.PARTY_GUESTS_PIN)
  assert.equal((await recover(guest.cookie)).statusCode, 403)
  assert.equal((await post('recovery?teamId=ignored', first.cookie, {recoveryCode: code, newPassword: secret()})).statusCode, 400)
  assert.equal((await post('recovery', first.cookie, {recoveryCode: code, newPassword: secret(), isHostTeam: true})).statusCode, 400)
  assert.equal((await recover(elsewhere.cookie)).statusCode, 401)
  assert.equal((await recover(first.cookie, secret())).json().code, 'invalid_recovery_code')
  assert.ok((await restore(fresh)).hostAccess)
  let previous = next
  let displaced = signedIn
  for (let i = 0; i < 2; i++) {
    const replacement = secret()
    const recovered = await recover(first.cookie, code, replacement)
    assert.equal(recovered.statusCode, 200)
    assert.ok(recovered.headers['set-cookie'].startsWith('__Host-bingo_host_session=;'))
    assert.ok(recovered.headers['set-cookie'].includes('Max-Age=0'))
    assert.deepEqual(recovered.json(), first.session)
    assert.deepEqual(await restore(fresh), first.session)
    assert.deepEqual(await restore(displaced), second.session)
    assert.equal((await post('session', second.cookie, {password: previous})).json().code, 'invalid_password')
    displaced = renewed(second, await post('session', second.cookie, {password: replacement}))
    previous = replacement
    assert.ok((await restore(unaffected, other)).hostAccess)
    assert.deepEqual(await board(), before)
  }

  const regenerated = await hostCommand(env, gameId)
  assert.ok(code !== regenerated)
  assert.equal((await recover(first.cookie)).json().code, 'invalid_recovery_code')
  assert.ok((await restore(displaced)).hostAccess)
  const finalPassword = secret()
  assert.equal((await recover(first.cookie, regenerated, finalPassword)).statusCode, 200)
  assert.deepEqual(await restore(displaced), second.session)
  const latest = renewed(first, await post('session', first.cookie, {password: finalPassword}))
  assert.ok((await restore(unaffected, other)).hostAccess)

  await t.test('a host signing out while a change waits prevents the password change', async () => {
    let pending
    await db.transaction().execute(async trx => {
      await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId).forUpdate().execute()
      pending = change(latest, finalPassword, secret()).then(reply => reply)
      await waitForBlockedRequest(trx)
      const signedOut = await app.inject({method: 'DELETE', url: base + '/host/session', headers: {cookie: latest}})
      assert.equal(signedOut.statusCode, 200)
    })
    const denied = await pending
    assert.equal(denied.statusCode, 403)
    assert.ok(!denied.headers['set-cookie'])
    assert.deepEqual(await restore(latest), first.session)
  })

  const active = renewed(first, await post('session', first.cookie, {password: finalPassword}))
  await t.test('recovery rechecks team membership after credential verification', async () => {
    let pending
    await db.transaction().execute(async trx => {
      await trx.selectFrom('host_credentials').select('game_id').where('game_id', '=', gameId).forUpdate().execute()
      pending = recover(second.cookie, regenerated).then(reply => reply)
      await waitForBlockedRequest(trx)
      await trx.updateTable('team_sessions').set({revoked_at: new Date()}).where('id', '=', second.session.sessionId).execute()
    })
    const denied = await pending
    assert.equal(denied.statusCode, 401)
    assert.equal(denied.json().code, 'session_expired')
    assert.ok((await restore(active)).hostAccess)
  })

  await t.test('concurrent wrong recovery codes are limited separately from password guesses', async () => {
    const attempt = recoveryCode => app.inject({
      method: 'POST', url: base + '/host/recovery', remoteAddress: '127.0.0.2',
      headers: {cookie: first.cookie}, payload: {recoveryCode, newPassword: secret()},
    })
    const replies = await Promise.all(Array.from({length: 6}, () => attempt(secret())))
    assert.equal(replies.filter(reply => reply.json().code === 'invalid_recovery_code').length, 5)
    const limited = await attempt(regenerated)
    assert.equal(limited.statusCode, 429)
    assert.ok(Number(limited.headers['retry-after']) > 0)
    assert.ok((await restore(active)).hostAccess)
  })

  await t.test('failure to issue the replacement session rolls back the password and revocations', async () => {
    const owner = connectDatabase(settings('services.env').MIGRATION_DATABASE_URL)
    try {
      await sql`revoke insert on host_sessions from bingo_app`.execute(owner)
      const failed = await change(active, finalPassword, secret())
      assert.equal(failed.statusCode, 503)
      assert.ok(!failed.headers['set-cookie'])
      assert.ok((await restore(active)).hostAccess)
      await sql`grant insert on host_sessions to bingo_app`.execute(owner)
      const signedIn = await app.inject({method: 'POST', url: base + '/host/session', remoteAddress: '127.0.0.2',
        headers: {cookie: first.cookie}, payload: {password: finalPassword}})
      assert.equal(signedIn.statusCode, 200)
    } finally {
      await owner.destroy()
    }
  })
})
