import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'

const project = 'birthday-photo-bingo-test-' + randomUUID()
const directory = join('.local', project)
const env = { ...process.env, BINGO_LOCAL_PROJECT: project, BINGO_POSTGRES_PORT: '0', BINGO_S3_PORT: '0' }
delete env.BINGO_S3_ENDPOINT
delete env.BINGO_S3_SIGNING_ENDPOINT
const run = (command, stdio = 'inherit') => execFileSync(process.execPath, [process.env.npm_execpath, 'run', command], { env, stdio })
const settings = (file) => parseEnv(readFileSync(join(directory, file), 'utf8'))
const query = async (sql, values, role = 'DATABASE_URL') => {
  const client = new pg.Client({ connectionString: settings('services.env')[role] })
  await client.connect()
  try {
    return (await client.query(sql, values)).rows
  } finally {
    await client.end()
  }
}

try {
  // Interrupt the seed at the second team's board, after the game and the host board have committed.
  run('local:services')
  run('local:migrate')
  await query(`alter table boards add constraint rehearse_guest_failure
    check (team_id <> '00000000-0000-4000-8000-000000000003')`, [], 'MIGRATION_DATABASE_URL')
  assert.throws(() => run('local:setup', 'pipe'), error => error.stderr.toString().includes('rehearse_guest_failure'))
  const readBoards = () => query('select b.id, t.display_name from boards b join teams t on t.id = b.team_id order by t.display_name')
  const partial = await readBoards()
  assert.deepEqual(partial.map(board => board.display_name), ['Birthday Crew'])
  await query('alter table boards drop constraint rehearse_guest_failure', [], 'MIGRATION_DATABASE_URL')
  run('local:setup')
  assert.deepEqual((await readBoards())[0], partial[0])

  console.log('Setup recovered the guest board and retained the host board.')

  const boardSpaces = () => query(`select t.game_id, t.id as team_id, b.id as board_id, s.id as space_id,
    s.position, s.game_challenge_id from teams t join boards b on b.team_id = t.id
    join board_spaces s on s.board_id = b.id order by t.id, s.position`)
  const initial = await boardSpaces()
  assert.equal(initial.length, 32)
  assert.equal(new Set(initial.map(space => space.board_id)).size, 2)
  const originalKey = settings('storage.env')
  run('local:setup')
  assert.deepEqual(await boardSpaces(), initial)
  const edit = 'Nuestro deseo de cumpleaños'
  const wish = () => query("select id, title_es from game_challenges where title_en = 'Birthday wish'")
  const [canonicalWish] = await wish()
  assert.equal(canonicalWish.title_es, 'Un deseo')
  await query('update game_challenges set title_es = $1 where id = $2', [edit, canonicalWish.id])

  const key = 'checks/developer-photo.bin'
  const bytes = Uint8Array.from([66, 105, 110, 103, 111, 0, 255])
  const storage = createObjectStorage({ ...settings('services.env'), ...originalKey })
  try {
    assert.equal((await fetch(await storage.signUpload(key), { method: 'PUT', body: bytes })).status, 200)
    assert.deepEqual(await storage.readObject(key), bytes)
  } finally {
    storage.close()
  }

  async function assertDeveloperData() {
    assert.deepEqual(await boardSpaces(), initial)
    assert.deepEqual(await wish(), [{ id: canonicalWish.id, title_es: edit }])
    const currentKey = settings('storage.env')
    assert.ok(originalKey.S3_ACCESS_KEY_ID === currentKey.S3_ACCESS_KEY_ID, 'application key ID changed')
    assert.ok(originalKey.S3_SECRET_ACCESS_KEY === currentKey.S3_SECRET_ACCESS_KEY, 'application secret changed')
    const reader = createObjectStorage({ ...settings('services.env'), ...originalKey })
    try {
      assert.deepEqual(await reader.readObject(key), bytes)
    } finally {
      reader.close()
    }
  }

  run('local:setup')
  await assertDeveloperData()
  run('local:down')
  run('local:setup')
  await assertDeveloperData()

  // The suites inherit the edited project's environment, just as they would in a developer's shell.
  for (const command of ['test:local:services', 'test:local:database', 'test:local:storage']) {
    run(command)
  }
  await assertDeveloperData()
  console.log('Setup, restart and all three isolated suites preserved the edited game, board spaces and private file.')

  run('local:reset:destructive')
  assert.deepEqual(await wish(), [canonicalWish])
  const assignments = (spaces) => spaces.map(({ game_id, team_id, position, game_challenge_id }) =>
    ({ game_id, team_id, position, game_challenge_id }))
  assert.deepEqual(assignments(await boardSpaces()), assignments(initial))
  const cleanStore = createObjectStorage({ ...settings('services.env'), ...settings('storage.env') })
  try {
    await assert.rejects(cleanStore.readObject(key), { name: 'NoSuchKey' })
  } finally {
    cleanStore.close()
  }
  console.log('Reset restored both canonical boards and cleared the test photo.')
} finally {
  if (existsSync(directory)) {
    execFileSync('docker', ['compose', '-p', project, 'down', '--volumes'], { env, stdio: 'inherit' })
    rmSync(directory, { recursive: true })
  }
}
