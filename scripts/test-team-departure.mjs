import assert from 'node:assert/strict'
import {test} from 'node:test'
import {sql} from 'kysely'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

test('a device confirms the consequences of leaving its team', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:services', 'pipe')
  run('local:migrate', 'pipe')
  run('local:party', 'pipe')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  const app = createApp(db, undefined, undefined, env)
  t.after(async () => { await app.close(); await db.destroy() })
  const gameId = (await app.inject({url: '/api/games/current'})).json().id
  const base = '/api/games/' + gameId
  const send = (path, device, payload, method = 'POST') => app.inject({
    url: base + path, method, payload,
    headers: {cookie: device?.cookies.map(c => c.name + '=' + c.value).join('; ') ?? ''},
  })
  const create = displayName => send('/teams', null, {displayName, pin: '0123', confirmPin: '0123'})
  const join = device => send('/teams/' + device.json().team.id + '/join', null, {pin: '0123'})
  const preview = device => send('/session/leave-preview', device, {sessionId: device.json().sessionId})
  const restore = device => send('/session', device, undefined, 'GET')
  const leave = (device, deleteTeam) => send('/session/leave', device, {sessionId: device.json().sessionId, deleteTeam})

  await t.test('offline members count, shared cookies count once and concurrent leaves need fresh consent', async () => {
    const first = await create('Cousins')
    assert.equal((await restore(first)).statusCode, 200)
    assert.deepEqual((await preview(first)).json(), {deleteTeam: true})
    const second = await join(first)
    assert.deepEqual((await preview(first)).json(), {deleteTeam: false})
    assert.equal((await leave(first, true)).json().code, 'confirmation_changed')
    const replies = await Promise.all([leave(first, false), leave(second, false)])
    assert.deepEqual(replies.map(r => r.statusCode).sort(), [200, 409])
    const index = replies.findIndex(r => r.statusCode === 200)
    const devices = [first, second]
    assert.deepEqual(replies[index].json(), {left: true})
    assert.equal((await restore(devices[index])).statusCode, 401)
    assert.equal(replies[1 - index].json().code, 'confirmation_changed')
    assert.equal((await restore(devices[1 - index])).statusCode, 200)
    assert.deepEqual((await preview(devices[1 - index])).json(), {deleteTeam: true})
  })

  const claim = () => send('/host/claim', null, {displayName: 'Family', pin: env.HOST_PIN})
  await t.test('only explicit last departure frees the host role and preserves the setup, even after a failed delete', async () => {
    const host = await claim()
    assert.equal(host.statusCode, 200)
    assert.equal((await send('/host/participation', host, {hostTeamCompetes: false}, 'PUT')).statusCode, 200)
    const setup = () => db.selectFrom('game_challenges').selectAll().where('game_id', '=', gameId).orderBy('id').execute()
    const original = await setup()
    const phone = await send('/teams/' + host.json().team.id + '/join', null, {pin: env.HOST_PIN})
    await db.updateTable('team_sessions').set({expires_at: new Date(0)}).where('id', '=', phone.json().sessionId).execute()
    assert.equal((await restore(phone)).statusCode, 401)
    assert.equal((await claim()).json().code, 'host_claimed')
    assert.deepEqual((await preview(host)).json(), {deleteTeam: true})
    const admin = connectDatabase(env.MIGRATION_DATABASE_URL)
    try {
      await sql`revoke delete on teams from bingo_app`.execute(admin)
      const failure = await leave(host, true)
      assert.equal(failure.statusCode, 503)
      assert.equal(failure.headers['set-cookie'], undefined)
      assert.deepEqual((await restore(host)).json(), host.json())
    } finally {
      await sql`grant delete on teams to bingo_app`.execute(admin)
      await admin.destroy()
    }
    const left = await leave(host, true)
    assert.equal(left.statusCode, 200)
    assert.equal(left.cookies.filter(cookie => cookie.maxAge === 0).length, 2)
    assert.equal((await restore(host)).statusCode, 401)
    assert.deepEqual(await setup(), original)
    assert.equal((await db.selectFrom('games').select('host_team_competes').where('id', '=', gameId).executeTakeFirst()).host_team_competes, false)
    assert.deepEqual(await db.selectFrom('teams').select('id').where('is_host_team', '=', true).execute(), [])
  })

  const host = await claim()
  assert.equal(host.statusCode, 200)
  const {hostSessionId} = host.json().hostAccess
  const remove = (team, actor = host, body = {hostSessionId}) =>
    send('/host/teams/' + team.json().team.id, actor, body, 'DELETE')
  await t.test('only the signed-in host can remove a guest team, revoking all remaining devices', async () => {
    const guest = await create('Abandoned')
    const phone = await join(guest)
    assert.equal((await remove(guest, null)).statusCode, 401)
    assert.equal((await remove(guest, guest)).statusCode, 403)
    assert.equal((await remove(host)).statusCode, 403)
    assert.equal((await remove(guest, host, {hostSessionId: guest.json().sessionId})).statusCode, 403)
    assert.equal((await remove(guest, host, {hostSessionId, force: true})).statusCode, 400)
    assert.equal((await send('/session/leave', guest, {sessionId: phone.json().sessionId, deleteTeam: false})).statusCode, 401)
    assert.equal((await send('/session/leave', guest, {sessionId: guest.json().sessionId})).statusCode, 400)
    assert.equal((await restore(guest)).statusCode, 200)
    assert.deepEqual((await remove(guest)).json(), {sessionId: host.json().sessionId, hostSessionId})
    for (const device of [guest, phone]) assert.equal((await restore(device)).statusCode, 401)
    assert.equal((await join(guest)).json().code, 'team_unavailable')
    assert.equal((await remove(guest)).statusCode, 409)
    assert.equal((await restore(host)).statusCode, 200)
  })

  await t.test('a simultaneous join either preserves the team or finds it gone', async () => {
    const guest = await create('Neighbors')
    assert.deepEqual((await preview(guest)).json(), {deleteTeam: true})
    const [arrival, departure] = await Promise.all([join(guest), leave(guest, true)])
    if (arrival.statusCode === 200) {
      assert.equal(departure.json().code, 'confirmation_changed')
      assert.equal((await restore(arrival)).statusCode, 200)
      assert.equal((await restore(guest)).statusCode, 200)
    } else {
      assert.equal(arrival.json().code, 'team_unavailable')
      assert.equal(departure.statusCode, 200)
      assert.equal((await restore(guest)).statusCode, 401)
    }
  })

  await t.test('Start serializes with removals and preserves boards and scores through the final departure and End', async () => {
    const racing = await create('Racing')
    const guest = await create('Players')
    assert.deepEqual((await preview(guest)).json(), {deleteTeam: true})
    const [start, removal] = await Promise.all([send('/host/start', host, {hostTeamCompetes: false}), remove(racing)])
    assert.equal(start.statusCode, 200)
    if (removal.statusCode === 200) assert.equal((await restore(racing)).statusCode, 401)
    else {
      assert.equal(removal.json().code, 'already_started')
      assert.ok((await restore(racing)).json().boardId)
    }
    assert.equal((await leave(guest, true)).json().code, 'confirmation_changed')
    const board = (await restore(guest)).json().boardId
    assert.ok(board)
    const scores = () => db.selectFrom('scoring_events').select('id').where('team_id', '=', guest.json().team.id).execute()
    const original = await scores()
    assert.equal(original.length, 1)
    let member = guest
    for (const phase of ['playing', 'ended']) {
      if (phase === 'ended') assert.equal((await send('/host/end', host)).statusCode, 200)
      assert.equal((await remove(member)).json().code, 'already_started')
      assert.deepEqual((await preview(member)).json(), {deleteTeam: false})
      assert.equal((await leave(member, false)).statusCode, 200)
      assert.equal((await restore(member)).statusCode, 401)
      member = await join(guest)
      assert.equal(member.json().game.phase, phase)
      assert.equal(member.json().boardId, board)
      assert.deepEqual(await scores(), original)
    }
  })
})
