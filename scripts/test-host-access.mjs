import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createApp} from '../server/src/app.ts'
import {connectDatabase} from '../server/src/database/connect.ts'
import {disposableProject} from './disposable-project.mts'

test('one host team grants independent controls per device', async t => {
  const {run, settings, cleanup} = disposableProject()
  t.after(cleanup)
  run('local:setup', 'pipe')
  const env = settings('services.env')
  const db = connectDatabase(env.DATABASE_URL)
  t.after(() => db.destroy())
  const pin = '0425'
  const start = (value = pin) => {
    const server = createApp(db, undefined, undefined, {...env, HOST_PIN: value})
    t.after(() => server.close())
    return server
  }
  const app = start()
  const game = (await app.inject({url: '/api/games/current'})).json().id
  const base = '/api/games/' + game
  const post = (path, payload, cookie = '', server = app) => server.inject({
    method: 'POST', url: base + path, headers: {cookie}, payload,
  })
  const claim = (displayName, guess = pin) => post('/host/claim', {displayName, pin: guess})
  assert.equal((await claim('Family', '2222')).statusCode, 401)
  const claims = await Promise.all([claim('Family'), claim('Friends')])
  assert.deepEqual(claims.map(r => r.statusCode).sort(), [200, 409])
  const winner = claims.find(r => r.statusCode === 200)
  assert.equal(winner.json().team.isHostTeam, true)
  assert.ok(winner.json().hostAccess.hostSessionId)
  assert.equal(winner.headers['set-cookie'].length, 2)
})
