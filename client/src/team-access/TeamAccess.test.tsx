// @vitest-environment jsdom
import {emptyScore} from '../board/score.fixture'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App'

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test.each(['session_required', 'session_expired'])('only a previous visit with team access warrants a rejoin warning (%s)', async code => {
  localStorage.setItem('bingo.language', 'en')
  const team = {id: 'guest', displayName: 'Guests', isHostTeam: false}
  let valid = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/teams')) return Response.json({teams: [team], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
    if (valid && url === '/api/games/first/session') return Response.json({
      sessionId: 'phone', game: {id: 'first', phase: 'before_start'}, team, boardId: null, hostAccess: null,
    })
    return Response.json({code}, {status: 401})
  })
  history.replaceState(null, '', '/?game=first')
  const page = render(<App />)
  await screen.findByText('Waiting for the host')
  history.replaceState(null, '', '/?game=second')
  page.rerender(<App />)
  await screen.findByText('Choose your team')
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  expect(screen.queryByRole('alert')).toBeNull()
  valid = false
  history.replaceState(null, '', '/?game=first')
  page.rerender(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión terminó')
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  expect(screen.getByRole('alert').textContent).toContain('Your session has ended')
})

test('the host team gets bilingual setup instructions before authenticating', async () => {
  localStorage.setItem('bingo.language', 'en')
  vi.stubGlobal('fetch', async () => Response.json({
    sessionId: 'phone', game: {id: 'party', phase: 'before_start'},
    team: {id: 'host', displayName: 'Birthday Crew', isHostTeam: true}, boardId: null, hostAccess: null,
  }))
  render(<App />)
  await screen.findByRole('heading', {name: 'Get ready to host!'})
  screen.getByText(/Open Host controls/)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByRole('heading', {name: '¡Prepara el juego!'})
  screen.getByText(/Abre Anfitrión/)
  fireEvent.click(screen.getByRole('link', {name: 'Anfitrión'}))
  screen.getByLabelText('PIN de anfitrión de 4 dígitos')
  expect(screen.queryByText('Antes de empezar')).toBeNull()
})

test('a guest joins and resumes the bilingual lobby without requesting a board', async () => {
  localStorage.setItem('bingo.language', 'en')
  const team = {id: 'guest-id', displayName: 'Party Guests'}
  const context = {
    sessionId: 'phone', game: {id: 'party', phase: 'before_start'},
    team: {...team, isHostTeam: false}, boardId: null, hostAccess: null,
  }
  let joined = false
  const requests: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url)
    if (url.endsWith('/session')) return joined ? Response.json(context) : Response.json({code: 'session_required'}, {status: 401})
    if (url.endsWith('/teams')) return Response.json({teams: [context.team], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
    if (url.endsWith('/join')) {
      joined = true
      return Response.json(context)
    }
    throw new Error('Unexpected request')
  })
  const page = render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Party Guests'}))
  screen.getByRole('heading', {name: 'Join Party Guests?'})
  expect(screen.queryByLabelText('4-digit team PIN')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Cancel'}))
  fireEvent.click(screen.getByRole('button', {name: 'Party Guests'}))
  fireEvent.click(screen.getByRole('button', {name: 'Continue'}))
  fireEvent.change(screen.getByLabelText('4-digit team PIN'), {target: {value: '0123'}})
  fireEvent.click(screen.getByRole('button', {name: 'Join team'}))
  await screen.findByRole('heading', {name: 'Waiting for the host'})
  screen.getByRole('heading', {name: 'Party Guests'})
  screen.getByText(/upload photos when the host starts the game/i)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByText(/subir fotos cuando el anfitrión inicie el juego/i)
  page.unmount()
  render(<App />)
  await screen.findByRole('heading', {name: 'Esperando al anfitrión'})
  expect(screen.queryByRole('link')).toBeNull()
  expect(requests.filter(url => url.includes('/boards/'))).toEqual([])
})

test('a guest can switch languages, correct their PIN and return in their chosen language', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-GT'])
  let joined = false
  const team = { id: 'guest-id', displayName: 'Party Guests' }
  const context = { game: {id: 'party', phase: 'playing'}, team, boardId: 'board-id', sessionId: 'session-id' }
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/boards/board-id')) return Response.json({...context, score: emptyScore, phase: 'playing', spaces: []})
    if (url.endsWith('/session')) return joined ? Response.json(context) : Response.json({ code: 'session_required' }, { status: 401 })
    if (url.endsWith('/teams')) return Response.json({teams: [{...team, isHostTeam: false}], phase: 'playing', canCreateTeam: false, canClaimHost: false})
    if (options?.body === JSON.stringify({ pin: '0123' })) {
      joined = true
      return Response.json(context)
    }
    return Response.json({ code: 'invalid_pin' }, { status: 401 })
  })
  const page = render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Party Guests'}))
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  screen.getByRole('heading', {name: 'Join Party Guests?'})
  fireEvent.click(screen.getByRole('button', {name: 'Continue'}))
  const pin = screen.getByLabelText('4-digit team PIN')
  fireEvent.change(pin, {target: {value: '9999'}})
  fireEvent.click(screen.getByRole('button', {name: 'Join team'}))
  expect((await screen.findByRole('alert')).textContent).toContain('Incorrect PIN')
  fireEvent.change(pin, {target: {value: '0123'}})
  fireEvent.click(screen.getByRole('button', {name: 'Join team'}))
  await screen.findByRole('heading', {name: 'Our board'})
  page.unmount()
  render(<App />)
  await screen.findByText('Party Guests')
  expect(document.documentElement.lang).toBe('en')
})

test('families correct a mismatched PIN and taken team name in either language', async () => {
  localStorage.setItem('bingo.language', 'es')
  const attempts: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/session')) return Response.json({code: 'session_required'}, {status: 401})
    if (url.endsWith('/teams') && options?.method === 'POST') {
      const input = JSON.parse(String(options.body))
      attempts.push(input)
      if (input.displayName === 'Familia') return Response.json({code: 'name_taken'}, {status: 409})
      return Response.json({
        game: {id: 'party', phase: 'before_start'}, sessionId: 'guest-session', boardId: null, hostAccess: null,
        team: {id: 'guest', displayName: input.displayName, isHostTeam: false},
      })
    }
    if (url.endsWith('/teams')) return Response.json({teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
    throw new Error('Unexpected request')
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Crear un equipo'}))
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), {target: {value}})
  type('Nombre del equipo', 'Familia')
  type('PIN de 4 dígitos del equipo', '0123')
  type('Confirma el PIN', '0124')
  fireEvent.click(screen.getByRole('button', {name: 'Crear equipo'}))
  expect((await screen.findByRole('alert')).textContent).toContain('no coinciden')
  expect(attempts).toHaveLength(0)
  type('Confirma el PIN', '0123')
  fireEvent.click(screen.getByRole('button', {name: 'Crear equipo'}))
  expect((await screen.findByRole('alert')).textContent).toContain('otro equipo')
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  expect(screen.getByRole('alert').textContent).toContain('already taken')
  type('Team name', 'Cousins')
  fireEvent.click(screen.getByRole('button', {name: 'Create team'}))
  await screen.findByRole('heading', {name: 'Waiting for the host'})
  screen.getByText(/tap your team name in the footer and choose Show PIN/i)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByText(/toca el nombre de tu equipo al pie de la página y elige Mostrar PIN/i)
  expect(screen.queryByText('0123')).toBeNull()
  expect(attempts).toEqual([
    {displayName: 'Familia', pin: '0123', confirmPin: '0123'}, {displayName: 'Cousins', pin: '0123', confirmPin: '0123'},
  ])
})
