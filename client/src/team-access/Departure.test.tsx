// @vitest-environment jsdom
import '../dialog.fixture'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'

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
