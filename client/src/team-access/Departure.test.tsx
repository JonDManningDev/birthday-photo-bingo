// @vitest-environment jsdom
import '../dialog.fixture'
import '../photo-uploads/canvas.fixture'
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {emptyScore} from '../board/score.fixture'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'
import {GameReadiness} from '../game-readiness/GameReadiness'

const member = {
  team: {id: 'family', displayName: 'Cousins', isHostTeam: false},
  game: {id: 'party', phase: 'before_start'}, sessionId: 'phone', boardId: null, hostAccess: null,
}
const lobby = {teams: [], phase: 'before_start', canClaimHost: true, canCreateTeam: true}
const signedOut = () => Response.json({code: 'session_required', requestId: 'left'}, {status: 401})
const click = (name: string) => fireEvent.click(screen.getByRole('button', {name}))
afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test.each([
  ['en', 'Leave team', 'Leave and delete team', 'Cancel', 'Sign in as host'],
  ['es', 'Salir del equipo', 'Salir y eliminar el equipo', 'Cancelar', 'Iniciar sesión como anfitrión'],
])('the last host can cancel or confirm deleting the named team in %s', async (language, leave, confirm, cancel, claim) => {
  localStorage.setItem('bingo.language', language)
  history.replaceState(null, '', '/?game=party')
  const host = {...member, team: {...member.team, isHostTeam: true}}
  const submissions: string[] = []
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/session')) return submissions.length ? signedOut() : Response.json(host)
    if (path.endsWith('/teams')) return Response.json(lobby)
    if (path.endsWith('/session/leave-preview')) return Response.json({deleteTeam: true})
    if (path.endsWith('/session/leave')) {
      submissions.push(String(options.body))
      return Response.json({left: true})
    }
    throw new Error('Unexpected request')
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  click(leave)
  await screen.findByRole('button', {name: confirm})
  expect(screen.getByRole('dialog').textContent).toContain('Cousins')
  expect(screen.getByRole('dialog').textContent).toContain(claim)
  click(cancel)
  expect(submissions).toHaveLength(0)
  click(leave)
  fireEvent.click(await screen.findByRole('button', {name: confirm}))
  await screen.findByRole('button', {name: claim})
  expect(screen.queryByRole('alert')).toBeNull()
  expect(submissions.map(value => JSON.parse(value))).toEqual([{sessionId: 'phone', deleteTeam: true}])
})

test('a conflict requires a new review instead of turning a confirmed sign-out into deletion', async () => {
  localStorage.setItem('bingo.language', 'en')
  history.replaceState(null, '', '/?game=party')
  let submissions = 0
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/session')) return Response.json(member)
    if (path.endsWith('/session/leave-preview')) return Response.json({deleteTeam: submissions > 0})
    if (path.endsWith('/session/leave')) {
      submissions++
      return Response.json({code: 'confirmation_changed', requestId: 'conflict'}, {status: 409})
    }
    throw new Error('Unexpected request')
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  click('Leave team')
  fireEvent.click(await screen.findByRole('button', {name: 'Leave on this device'}))
  expect((await screen.findByRole('alert')).textContent).toContain('Review')
  await screen.findByRole('button', {name: 'Leave and delete team'})
  click('Cancel')
  expect(submissions).toBe(1)
  screen.getByRole('button', {name: 'Show PIN'})
})

const player = {...member, boardId: 'board', game: {id: 'party', phase: 'playing'}}
const space = {id: 'one', position: 1, bingoLineKeys: [], currentPhotoVersionId: null,
  challenge: {title: {en: 'Smile', es: 'Sonríe'}, description: {en: 'Smile', es: 'Sonríe'}, artworkKey: 'camera'}}

test.each([
  ['en', 'Upload', 'Choose from library', 'Leave team', /photo finishes uploading/, 'Close', 'Retry upload'],
  ['es', 'Subir', 'Elegir de la galería', 'Salir del equipo', /termine de subir la foto/, 'Cerrar', 'Reintentar subida'],
] as const)('leaving is blocked during transfer, available on interruption and after acceptance in %s',
  async (language, upload, library, leave, warning, close, retry) => {
    localStorage.setItem('bingo.language', language)
    history.replaceState(null, '', '/?game=party#space=one&view=upload')
    const transfers: ((reply: Response) => void)[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      if (path.endsWith('/session')) return Response.json(player)
      if (path.endsWith('/board')) return Response.json({...player, phase: 'playing', score: emptyScore, spaces: [space]})
      if (path.endsWith('/accept')) return Response.json({
        state: 'accepted', attemptId: path.split('/').at(-2), boardSpaceId: 'one', photoVersionId: 'version',
        acceptedAt: '2026-12-11T00:00:00Z', isScoringEligible: true, score: null,
      })
      if (path.includes('photo-upload-attempts')) return Response.json({
        state: 'upload_required', attemptId: path.split('/').at(-1), uploadUrl: 'https://garage.test/staged',
      })
      if (path === 'https://garage.test/staged') return new Promise<Response>(resolve => transfers.push(resolve))
      throw new Error('Unexpected request')
    })
    render(<App />)
    fireEvent.change(await screen.findByLabelText(library), {target: {files: [new File(['private'], 'photo.jpg')]}})
    click(upload)
    const blocked = () => screen.getByRole('button', {name: leave}).hasAttribute('disabled')
    for (const status of [500, 200]) {
      await waitFor(() => expect(transfers).toHaveLength(1))
      click('Cousins')
      expect(blocked()).toBe(true)
      screen.getByText(warning)
      await act(async () => transfers.shift()!(new Response(null, {status})))
      expect(blocked()).toBe(false)
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: close}))
      if (status === 500) click(retry)
    }
    expect(screen.getByRole('status').textContent).toMatch(/Processing|Procesando/)
  })

test.each([
  ['en', 'Remove team', 'Cancel', /sign out all/],
  ['es', 'Eliminar equipo', 'Cancelar', /sesión de todos/],
] as const)('the host reviews removal of a named guest team before Start in %s', async (language, remove, cancel, warning) => {
  const scope = {gameId: 'party', sessionId: 'phone', hostSessionId: 'grant'}
  const teams = [
    {id: 'host', isHostTeam: true, displayName: 'Hosts', hasPin: false, competes: true},
    {...member.team, hasPin: true, competes: true},
  ]
  const submissions: unknown[] = []
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path === '/api/games/party/host/teams/family' && options.method === 'DELETE') {
      submissions.push(JSON.parse(String(options.body)))
      teams.pop()
      return Response.json({sessionId: 'phone', hostSessionId: 'grant'})
    }
    return Response.json({...scope, phase: 'before_start', teams, hostTeamCompetes: true,
      challengeCount: 16, requiredCount: 0, targetSize: 16, competitorCount: teams.length, blockers: []})
  })
  render(<GameReadiness scope={scope} language={language} phase="before_start" closeHost={vi.fn()}
    restoreSession={vi.fn()} observePhase={vi.fn()} />)
  const action = await screen.findByRole('button', {name: remove + ' · Cousins'})
  expect(screen.queryByRole('button', {name: remove + ' · Hosts'})).toBeNull()
  fireEvent.click(action)
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toMatch(warning)
  expect(dialog.textContent).toContain('Cousins')
  click(cancel)
  expect(submissions).toEqual([])
  fireEvent.click(action)
  click(remove)
  await waitFor(() => expect(screen.queryByText('Cousins')).toBeNull())
  expect(submissions).toEqual([{hostSessionId: 'grant'}])
})

test.each([
  ['en', 'Leave team', 'Leave on this device', 'Choose from library', 'Continue', 'Join team', 'No image selected'],
  ['es', 'Salir del equipo', 'Salir en este dispositivo', 'Elegir de la galería', 'Continuar', 'Unirme al equipo', 'Ninguna imagen seleccionada'],
])('switching teams in %s discards drafts, private views and a delayed session reply',
  async (language, leave, confirm, library, next, join, empty) => {
    localStorage.setItem('bingo.language', language)
    history.replaceState(null, '', '/?game=party#space=one&view=upload')
    const other = {...player, sessionId: 'second', boardId: 'second-board',
      team: {id: 'friends', displayName: 'Friends', isHostTeam: false}}
    let left = false
    let delayed: ((reply: Response) => void) | undefined
    let opened = false
    vi.stubGlobal('fetch', async (path: string) => {
      if (path.endsWith('/session')) {
        if (left) return signedOut()
        if (opened) return new Promise<Response>(resolve => { delayed = resolve })
        opened = true
        return Response.json(player)
      }
      if (path.endsWith('/board')) return Response.json({...player, score: emptyScore, phase: 'playing', spaces: [space]})
      if (path.endsWith('/session/leave-preview')) return Response.json({deleteTeam: false})
      if (path.endsWith('/session/leave')) {
        left = true
        return Response.json({left: true})
      }
      if (path.endsWith('/teams')) return Response.json({...lobby, phase: 'playing', teams: [player.team, other.team]})
      if (path.endsWith('/friends/join')) return Response.json(other)
      if (path.endsWith('/second-board')) return Response.json({...other, score: emptyScore, phase: 'playing',
        spaces: [{...space, id: 'two', challenge: {...space.challenge, title: {en: 'Fiesta', es: 'Fiesta'}}}]})
      throw new Error('Unexpected request')
    })
    render(<App />)
    fireEvent.change(await screen.findByLabelText(library), {target: {files: [new File(['private'], 'private.jpg')]}})
    screen.getByText(/private.jpg/)
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(delayed).toBeTypeOf('function'))
    click('Cousins')
    click(leave)
    fireEvent.click(await screen.findByRole('button', {name: confirm}))
    fireEvent.click(await screen.findByRole('button', {name: 'Friends'}))
    click(next)
    fireEvent.change(screen.getByLabelText(/PIN/), {target: {value: '1234'}})
    click(join)
    const tile = await screen.findByRole('link', {name: /Fiesta/})
    await act(async () => delayed!(Response.json(player)))
    expect(window.location.hash).toBe('')
    expect(screen.queryByText(/Cousins|private.jpg/)).toBeNull()
    fireEvent.click(tile)
    fireEvent.click(screen.getByRole('link', {name: /Upload|Subir/}))
    screen.getByText(empty)
  })

test('leaving in a shared tab clears the private view without waiting for polling or foregrounding', async () => {
  localStorage.setItem('bingo.language', 'en')
  history.replaceState(null, '', '/?game=party#space=one&view=upload')
  let left = false
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/session')) return left ? signedOut() : Response.json(player)
    if (path.endsWith('/teams')) return Response.json(lobby)
    return Response.json({...player, score: emptyScore, phase: 'playing', spaces: [space]})
  })
  render(<App />)
  await screen.findByLabelText('Choose from library')
  click('Cousins')
  left = true
  localStorage.removeItem('bingo.joined.party')
  fireEvent(window, new StorageEvent('storage', {key: 'bingo.joined.party', oldValue: 'yes', newValue: null}))
  await screen.findByText('Choose your team')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(window.location.hash).toBe('')
})

test('another tab starting a transfer during confirmation blocks departure until it finishes', async () => {
  localStorage.setItem('bingo.language', 'en')
  history.replaceState(null, '', '/?game=party')
  let transferring = false
  const locks = {
    request: (_name: string, _options: LockOptions, callback: LockGrantedCallback<unknown>) =>
      callback(transferring ? null : {name: 'available', mode: 'exclusive'}),
  }
  vi.stubGlobal('navigator', {locks})
  let left = false
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/session')) return left ? signedOut() : Response.json(player)
    if (path.endsWith('/teams')) return Response.json(lobby)
    if (path.endsWith('/session/leave-preview')) return Response.json({deleteTeam: false})
    if (path.endsWith('/session/leave')) {
      left = true
      return Response.json({left: true})
    }
    return Response.json({...player, score: emptyScore, phase: 'playing', spaces: [space]})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  click('Leave team')
  const submit = await screen.findByRole('button', {name: 'Leave on this device'})
  transferring = true
  fireEvent.click(submit)
  await screen.findByText(/photo finishes uploading/)
  expect(left).toBe(false)
  transferring = false
  fireEvent.click(submit)
  await screen.findByText('Choose your team')
})

test('losing a committed leave reply clears the shared visit and upload route without an expiry warning', async () => {
  localStorage.setItem('bingo.language', 'en')
  history.replaceState(null, '', '/?game=party#space=one&view=upload')
  let left = false
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/session')) return left ? signedOut() : Response.json(player)
    if (path.endsWith('/teams')) return Response.json(lobby)
    if (path.endsWith('/session/leave-preview')) return Response.json({deleteTeam: false})
    if (path.endsWith('/session/leave')) {
      left = true
      throw new TypeError('Connection lost')
    }
    return Response.json({...player, score: emptyScore, phase: 'playing', spaces: [space]})
  })
  render(<App />)
  await screen.findByLabelText('Choose from library')
  click('Cousins')
  click('Leave team')
  fireEvent.click(await screen.findByRole('button', {name: 'Leave on this device'}))
  await screen.findByText('Choose your team')
  expect(window.location.hash).toBe('')
  expect(screen.queryByRole('alert')).toBeNull()
})
