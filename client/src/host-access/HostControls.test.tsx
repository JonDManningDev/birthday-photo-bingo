// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'
import '../dialog.fixture'

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

test('retrying an unavailable invitation after host expiry closes controls', async () => {
  history.replaceState(null, '', '/?game=party#view=host')
  localStorage.setItem('bingo.language', 'es')
  let expired = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({
      sessionId: 'phone', game: {id: 'party', phase: 'before_start'},
      team: {id: 'host', displayName: 'Family', isHostTeam: true}, boardId: null,
      hostAccess: {hostSessionId: 'controls', expiresAt: new Date(Date.now() + 60_000).toISOString()},
    })
    if (url.endsWith('/host/invitation')) return expired
      ? Response.json({code: 'host_access_required'}, {status: 403})
      : Response.json({code: 'unavailable'}, {status: 503})
    return new Promise(() => {})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Compartir juego'}))
  expect((await screen.findByRole('alert')).textContent).toContain('invitación')
  expect(screen.queryByRole('button', {name: 'Imprimir'})).toBeNull()
  expired = true
  fireEvent.click(screen.getByRole('button', {name: 'Volver a intentar'}))
  await screen.findByRole('heading', {name: '¡Prepara el juego!'})
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('link', {name: 'Anfitrión'}))
  await screen.findByLabelText('PIN de anfitrión de 4 dígitos')
  expect(screen.queryByRole('button', {name: 'Compartir juego'})).toBeNull()
})

test('a host can correct the PIN, sign out on this device and reopen controls in Spanish', async () => {
  history.replaceState(null, '', '/?game=party#view=host')
  localStorage.setItem('bingo.language', 'en')
  const member = {
    sessionId: 'phone', game: {id: 'party', phase: 'before_start'},
    team: {id: 'host', displayName: 'Family', isHostTeam: true}, boardId: null, hostAccess: null,
  }
  const access = {hostSessionId: 'controls', expiresAt: new Date(Date.now() + 60_000).toISOString()}
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/host/session') && init?.method === 'POST') {
      if (init.body !== JSON.stringify({pin: '0123'})) return Response.json({code: 'invalid_pin'}, {status: 401})
      return Response.json({...member, hostAccess: access})
    }
    if (url.endsWith('/host/readiness')) return new Promise(() => {})
    return Response.json(member)
  })
  render(<App />)
  const field = await screen.findByLabelText('4-digit host PIN')
  fireEvent.change(field, {target: {value: '0124'}})
  fireEvent.click(screen.getByRole('button', {name: 'Sign in'}))
  expect((await screen.findByRole('alert')).textContent).toContain('Incorrect host PIN')
  fireEvent.change(field, {target: {value: '0123'}})
  fireEvent.click(screen.getByRole('button', {name: 'Sign in'}))
  fireEvent.click(await screen.findByRole('button', {name: 'Sign out of host controls'}))
  await screen.findByRole('heading', {name: 'Get ready to host!'})
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(screen.getByRole('link', {name: 'Anfitrión'}))
  fireEvent.change(await screen.findByLabelText('PIN de anfitrión de 4 dígitos'), {target: {value: '0123'}})
  fireEvent.click(screen.getByRole('button', {name: 'Iniciar sesión'}))
  await screen.findByRole('button', {name: 'Cerrar sesión de anfitrión'})
})

test('only an unclaimed lobby offers host sign-in, which opens controls immediately', async () => {
  history.replaceState(null, '', '/?game=party')
  localStorage.setItem('bingo.language', 'en')
  const team = {id: 'host', displayName: 'Family', isHostTeam: true}
  let claimed = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/teams')) return Response.json({teams: claimed ? [team] : [], phase: 'before_start', canCreateTeam: true, canClaimHost: !claimed})
    if (url.endsWith('/host/claim') && init?.body === JSON.stringify({displayName: 'Family', pin: '0123'})) {
      claimed = true
      return Response.json({
        sessionId: 'phone', game: {id: 'party', phase: 'before_start'}, team, boardId: null,
        hostAccess: {hostSessionId: 'controls', expiresAt: new Date(Date.now() + 60_000).toISOString()},
      })
    }
    if (url.endsWith('/host/readiness')) return new Promise(() => {})
    return Response.json({code: 'session_required'}, {status: 401})
  })
  const page = render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: 'Sign in as host'}))
  fireEvent.change(screen.getByLabelText('Team name'), {target: {value: 'Family'}})
  fireEvent.change(screen.getByLabelText('4-digit host PIN'), {target: {value: '0123'}})
  fireEvent.click(screen.getByRole('button', {name: 'Sign in'}))
  await screen.findByRole('button', {name: 'Sign out of host controls'})
  page.unmount()
  render(<App />)
  const row = await screen.findByRole('button', {name: 'Family'})
  expect(screen.queryByRole('button', {name: 'Sign in as host'})).toBeNull()
  fireEvent.click(row)
  fireEvent.click(screen.getByRole('button', {name: 'Continue'}))
  screen.getByLabelText('4-digit host PIN')
  expect(screen.queryByLabelText('4-digit team PIN')).toBeNull()
})

test('another tab signing out clears host controls immediately while retaining team membership', async () => {
  history.replaceState(null, '', '/?game=party#view=host')
  localStorage.setItem('bingo.language', 'en')
  const member = {
    sessionId: 'phone', game: {id: 'party', phase: 'ended'},
    team: {id: 'host', displayName: 'Family', isHostTeam: true}, boardId: null,
    hostAccess: {hostSessionId: 'controls', expiresAt: new Date(Date.now() + 60_000).toISOString()},
  }
  let stale = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session') && !stale) return Response.json(member)
    return new Promise(() => {})
  })
  render(<App />)
  await screen.findByRole('button', {name: 'Share game'})
  stale = true
  localStorage.removeItem('bingo.host.party')
  fireEvent(window, new StorageEvent('storage', {key: 'bingo.host.party', newValue: null}))
  expect(screen.queryByRole('button', {name: 'Share game'})).toBeNull()
  screen.getByRole('button', {name: 'Family'})
})
