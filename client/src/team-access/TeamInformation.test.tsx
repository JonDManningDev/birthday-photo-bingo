// @vitest-environment jsdom
import '../dialog.fixture'
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import {App} from '../App'
import {emptyScore} from '../board/score.fixture'

const guest = {
  sessionId: 'phone', game: {id: 'party', phase: 'before_start'},
  team: {id: 'family', displayName: 'Cousins', isHostTeam: false}, boardId: null, hostAccess: null,
}

beforeEach(() => {
  history.replaceState(null, '', '/?game=party')
  localStorage.setItem('bingo.language', 'en')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('waiting guests open Team from the footer and return focus to their team name', async () => {
  vi.stubGlobal('fetch', async () => Response.json(guest))
  render(<App />)
  const footer = await screen.findByRole('contentinfo')
  const trigger = within(footer).getByRole('button', {name: 'Cousins'})
  fireEvent.click(trigger)
  const team = screen.getByRole('dialog', {name: 'Team'})
  within(team).getByText('Cousins')
  fireEvent.click(within(team).getByRole('button', {name: 'Close'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test.each(['playing', 'ended'])('the board discards a delayed reply after membership changes while %s', async phase => {
  const session = {...guest, boardId: 'board', game: {id: 'party', phase}}
  let current = session
  let reply!: (response: Response) => void
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(current)
    if (url.endsWith('/boards/board')) return Response.json({...current, phase, spaces: [], score: emptyScore})
    if (url.endsWith('/reveal-pin')) return new Promise<Response>(resolve => { reply = resolve })
    throw new Error('Unexpected request')
  })
  render(<App />)
  await screen.findByText('0 points')
  fireEvent.click(screen.getByRole('button', {name: 'Cousins'}))
  fireEvent.click(screen.getByRole('button', {name: 'Show PIN'}))
  current = {...session, sessionId: 'new-device-session'}
  await act(async () => { fireEvent(window, new Event('online')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Cousins'}))
  await act(async () => reply(Response.json({pin: '0456'})))
  expect(screen.queryByText('0456')).toBeNull()
  screen.getByRole('button', {name: 'Show PIN'})
})

test('stale reveal prompts session restoration and host-only status never offers a PIN', async () => {
  const host = {...guest, sessionId: 'new', game: {id: 'party', phase: 'playing'},
    team: {id: 'host', displayName: 'Hosts', isHostTeam: true}}
  let switched = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(switched ? host : guest)
    switched = true
    return Response.json({code: 'session_changed', requestId: 'changed'}, {status: 401})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  fireEvent.click(screen.getByRole('button', {name: 'Show PIN'}))
  const trigger = await screen.findByRole('button', {name: 'Hosts'})
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(trigger)
  const team = screen.getByRole('dialog', {name: 'Team'})
  within(team).getByText('Hosts')
  expect(within(team).queryByText(/PIN/)).toBeNull()
})

test.each([
  ['en', 'Show PIN', 'Ask the host to reset', 'Check your connection'],
  ['es', 'Mostrar PIN', 'Pide al anfitrión', 'Revisa tu conexión'],
])('a legacy member gets PIN reset guidance and can retry in %s', async (language, show, guidance, offline) => {
  localStorage.setItem('bingo.language', language)
  const responses = [
    Response.json({code: 'pin_unavailable', requestId: 'old'}, {status: 409}),
    Response.json({code: 'unavailable', requestId: 'busy'}, {status: 503}),
    Response.json({pin: '0456'}),
  ]
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(guest) : responses.shift())
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  const reveal = () => fireEvent.click(screen.getByRole('button', {name: show}))
  reveal()
  expect((await screen.findByRole('alert')).textContent).toContain(guidance)
  reveal()
  expect((await screen.findByRole('alert')).textContent).toContain(offline)
  reveal()
  await screen.findByText('0456')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('backgrounding hides the current PIN and cancels pending reveals, even when replies arrive late', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const pending: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(guest)
    return new Promise<Response>(resolve => pending.push(resolve))
  })
  render(<App />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', {name}))
  const background = async () => {
    visibility.mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.queryByText('0123')).toBeNull()
    visibility.mockReturnValue('visible')
    await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  }
  fireEvent.click(await screen.findByRole('button', {name: 'Cousins'}))
  click('Show PIN')
  await act(async () => pending.shift()!(Response.json({pin: '0123'})))
  screen.getByText('0123')
  await background()
  click('Show PIN')
  screen.getByText('Getting PIN…')
  await background()
  click('Show PIN')
  click('Hide PIN')
  click('Show PIN')
  click('Close')
  click('Cousins')
  click('Show PIN')
  await act(async () => pending.pop()!(Response.json({pin: '4321'})))
  for (const reply of pending) {
    await act(async () => reply(Response.json({pin: '0123'})))
    screen.getByText('4321')
    expect(screen.queryByText('0123')).toBeNull()
  }
})

test.each([
  ['en', 'Show PIN', 'Hide PIN', 'Close'],
  ['es', 'Mostrar PIN', 'Ocultar PIN', 'Cerrar'],
])('a guest explicitly reveals their PIN without caching and hides it again in %s', async (language, show, hide, close) => {
  localStorage.setItem('bingo.language', language)
  const reveals: RequestInit[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(guest)
    if (url === '/api/games/party/teams/family/reveal-pin') {
      reveals.push(options)
      return Response.json({pin: '0123'})
    }
    throw new Error('Unexpected request')
  })
  render(<App />)
  const button = (name: string) => screen.getByRole('button', {name})
  const trigger = await screen.findByRole('button', {name: 'Cousins'})
  fireEvent.click(trigger)
  expect(reveals).toHaveLength(0)
  expect(screen.queryByText('0123')).toBeNull()
  fireEvent.click(button(show))
  await screen.findByText('0123')
  expect(reveals[0]).toMatchObject({method: 'POST', cache: 'no-store', body: JSON.stringify({sessionId: 'phone'})})
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('0123')
  fireEvent.click(button(hide))
  expect(screen.queryByText('0123')).toBeNull()
  fireEvent.click(button(show))
  await screen.findByText('0123')
  fireEvent.click(button(close))
  fireEvent.click(trigger)
  expect(screen.queryByText('0123')).toBeNull()
  expect(reveals).toHaveLength(2)
})
