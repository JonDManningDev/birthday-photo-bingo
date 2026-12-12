// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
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
