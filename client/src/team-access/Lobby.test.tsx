// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import {App} from '../App'

const guest = {id: 'guest', displayName: 'Cousins', isHostTeam: false}
const host = {id: 'host', displayName: 'Family', isHostTeam: true}
const lobby = {phase: 'before_start', canCreateTeam: true, canClaimHost: true, teams: [guest]}
const claimed = {...lobby, canClaimHost: false, teams: [guest, host]}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const button = (name: string) => screen.getByRole('button', {name})

beforeEach(() => {
  history.replaceState(null, '', '/?game=party')
  localStorage.setItem('bingo.language', 'en')
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  history.replaceState(null, '', '/')
})

test('visible lobby keeps its roster on 304, pauses when hidden and ignores a delayed response after returning', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const tags: (string | null)[] = []
  let delayed: (response: Response) => void
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/session')) return Response.json({code: 'session_required'}, {status: 401})
    tags.push(new Headers(init.headers).get('If-None-Match'))
    if (tags.length === 1) return Response.json(lobby, {headers: {ETag: '"first"'}})
    if (tags.length === 2) return new Response(null, {status: 304})
    if (tags.length === 3) return new Promise<Response>(resolve => { delayed = resolve })
    if (tags.length === 4) return Response.json(claimed, {headers: {ETag: '"claimed"'}})
    return Response.json(lobby, {headers: {ETag: '"first"'}})
  })
  await act(async () => { render(<App />) })
  const row = button('Cousins')
  await advance(4999)
  expect(tags).toEqual([null])
  await advance(1)
  expect(tags).toEqual([null, '"first"'])
  expect(button('Cousins')).toBe(row)
  await advance(20000)
  expect(tags).toHaveLength(3)
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  await advance(30000)
  expect(tags).toHaveLength(3)
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  await act(async () => { delayed(Response.json(lobby)) })
  button('Family')
  expect(screen.queryByText('Sign in as host')).toBeNull()
  await advance(5000)
  expect(tags).toEqual([null, '"first"', '"first"', '"first"', '"claimed"'])
  button('Sign in as host')
  expect(screen.queryByText('Family')).toBeNull()
})

test('a family keeps their draft, focus and PIN when another team arrives and sees End in Spanish', async () => {
  let current = lobby
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({code: 'session_required'}, {status: 401})
    return Response.json(current)
  })
  await act(async () => { render(<App />) })
  fireEvent.click(button('Create a team'))
  const input = screen.getByLabelText('Team name')
  fireEvent.change(input, {target: {value: 'Tíos'}})
  fireEvent.change(screen.getByLabelText('4-digit team PIN'), {target: {value: '0123'}})
  current = claimed
  await advance(5000)
  expect(document.activeElement).toBe(input)
  screen.getByDisplayValue('Tíos')
  screen.getByDisplayValue('0123')
  fireEvent.click(button('Español'))
  current = {...claimed, phase: 'ended', canCreateTeam: false}
  await advance(5000)
  expect(screen.getByRole('alert').textContent).toContain('Ya no se pueden crear equipos')
  expect(button('Crear equipo').hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('Cancelar'))
  button('Family')
  expect(screen.queryByText('Crear un equipo')).toBeNull()
})

test.each([
  ['join', 'team_unavailable', 'This team is no longer available', 'Este equipo ya no está disponible'],
  ['create', 'name_taken', 'already taken', 'otro equipo'],
  ['create', 'creation_closed', 'Team creation is closed', 'Ya no se pueden crear equipos'],
  ['host', 'host_claimed', 'Someone already created', 'Alguien ya creó'],
])('a %s conflict (%s) refreshes the roster immediately and keeps bilingual feedback', async (kind, code, english, spanish) => {
  let current = lobby
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/session')) return Response.json({code: 'session_required'}, {status: 401})
    if (init.method === 'POST') {
      current = {...claimed, teams: [host], ...(code === 'creation_closed' && {phase: 'ended', canCreateTeam: false})}
      return Response.json({code}, {status: kind === 'join' ? 401 : 409})
    }
    return Response.json(current)
  })
  await act(async () => { render(<App />) })
  if (kind === 'join') {
    fireEvent.click(button('Cousins'))
    fireEvent.click(button('Continue'))
  } else {
    fireEvent.click(button(kind === 'host' ? 'Sign in as host' : 'Create a team'))
    fireEvent.change(screen.getByLabelText('Team name'), {target: {value: 'Family'}})
  }
  fireEvent.change(screen.getByLabelText(kind === 'host' ? '4-digit host PIN' : '4-digit team PIN'), {target: {value: '0123'}})
  if (kind === 'create') fireEvent.change(screen.getByLabelText('Confirm PIN'), {target: {value: '0123'}})
  const submit = kind === 'host' ? 'Sign in' : kind === 'join' ? 'Join team' : 'Create team'
  await act(async () => { fireEvent.click(button(submit)) })
  expect(screen.getByRole('alert').textContent).toContain(english)
  if (code !== 'name_taken') expect(button(submit).hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('Español'))
  expect(screen.getByRole('alert').textContent).toContain(spanish)
  fireEvent.click(button(kind === 'join' ? 'Elegir otro equipo' : 'Cancelar'))
  button('Family')
  expect(screen.queryByText('Cousins')).toBeNull()
  expect(screen.queryByText('Iniciar sesión como anfitrión')).toBeNull()
})

test('a removed selection cannot advance to PIN entry and a host draft survives a claim and reopening', async () => {
  let current = lobby
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({code: 'session_required'}, {status: 401})
    return Response.json(current)
  })
  await act(async () => { render(<App />) })
  fireEvent.click(button('Cousins'))
  current = {...lobby, teams: []}
  await advance(5000)
  expect(screen.getByRole('alert').textContent).toContain('no longer available')
  expect(button('Continue').hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('Cancel'))
  fireEvent.click(button('Sign in as host'))
  const pin = screen.getByLabelText('4-digit host PIN')
  fireEvent.change(screen.getByLabelText('Team name'), {target: {value: 'Birthday'}})
  pin.focus()
  fireEvent.change(pin, {target: {value: '0123'}})
  current = claimed
  await advance(5000)
  expect(document.activeElement).toBe(pin)
  expect(button('Sign in').hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('alert').textContent).toContain('Someone already created')
  current = lobby
  await advance(5000)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button('Sign in').hasAttribute('disabled')).toBe(false)
  screen.getByDisplayValue('Birthday')
  screen.getByDisplayValue('0123')
})
