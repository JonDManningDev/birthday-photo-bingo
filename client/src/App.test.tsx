// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from './App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

test('the root link distinguishes incomplete setup from an empty party and retries in either language', async () => {
  let ready = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/games/current') return ready ? Response.json({id: 'party'})
      : Response.json({code: 'party_not_ready', requestId: 'test'}, {status: 503})
    if (url === '/api/games/party/session') return Response.json({code: 'session_required'}, {status: 401})
    if (url === '/api/games/party/teams') return Response.json({teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
    throw new Error('Unexpected link')
  })
  render(<App />)
  screen.getByRole('heading', {name: 'Birthday Photo Bingo'})
  screen.getByRole('status')
  expect((await screen.findByRole('alert')).textContent).toContain('The party isn’t ready yet')
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  expect(screen.getByRole('alert').textContent).toContain('La fiesta aún no está lista')
  ready = true
  fireEvent.click(screen.getByRole('button', {name: 'Volver a intentar'}))
  await screen.findByText('Aún no hay equipos.')
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  screen.getByText('No teams yet.')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a failed current game lookup can recover the signed-in device from the root', async () => {
  let interrupted = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/games/current') {
      if (interrupted) throw new TypeError('offline')
      return Response.json({id: 'party'})
    }
    if (url === '/api/games/party/session') return Response.json({
      sessionId: 'device', game: {id: 'party', phase: 'playing'}, boardId: null, hostAccess: null,
      team: {id: 'organizers', displayName: 'Organizers', isHostTeam: true},
    })
    throw new Error('Unexpected link')
  })
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain('Check your connection')
  interrupted = false
  fireEvent.click(screen.getByRole('button', {name: 'Try again'}))
  await screen.findByRole('heading', {name: 'Game status'})
  screen.getByText(/Your team is hosting without competing/)
  expect(location.search).toBe('')
})
