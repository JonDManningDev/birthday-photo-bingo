// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

const scope = {sessionId: 'device', hostSessionId: 'host-session'}
const crew = {id: 'crew', displayName: 'Birthday Crew', isHostTeam: true}
const guest = {id: 'guest', displayName: 'Guests', isHostTeam: false}
const counts = {accepted: 0, late: 0, processing: 0, outstanding: 0, failed: 0}

test.each([
  ['playing', 'Waiting for the first competing team.', 'Aún no hay equipos en competencia.', 'End game'],
  ['ended', 'No teams competed.', 'Ningún equipo compitió.', 'Refresh'],
])('Host only can follow an empty game while %s', async (phase, english, spanish, action) => {
  history.replaceState(null, '', '/?game=party#view=host')
  const teams = [{...crew, competes: false, joined: true, counts, attention: []}]
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({
      sessionId: scope.sessionId, game: {id: 'party', phase}, team: crew, boardId: null,
      hostAccess: {hostSessionId: scope.hostSessionId, expiresAt: new Date(Date.now() + 60000).toISOString()},
    })
    if (url.endsWith('/dashboard')) return Response.json({...scope, phase, teams, counts, standings: []})
    if (url.endsWith('/leaderboard')) return Response.json({sessionId: scope.sessionId, phase, standings: []})
    throw Error(url)
  })
  render(<App />)
  await screen.findByText(english)
  expect(screen.queryByText('0/0')).toBeNull()
  screen.getByRole('button', {name: action})
  screen.getByRole('button', {name: 'Game log'})
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByText(spanish)
  fireEvent.click(screen.getByRole('link', {name: 'Posiciones'}))
  await screen.findByText(spanish)
  expect(screen.queryByRole('table')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  screen.getByText(english)
})

test.each(['playing', 'ended'])('filter host history by roster and event while %s', async phase => {
  localStorage.setItem('bingo.language', 'en')
  history.replaceState(null, '', '/?game=party#view=host')
  const game = {id: 'party', phase}
  const teams = [crew, guest].map(team => ({...team, competes: !team.isHostTeam, joined: true, counts, attention: []}))
  const standings = [{id: guest.id, displayName: guest.displayName, bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 1}]
  const score = {lineKeys: [], milestones: [], pointsEarned: 0}
  const occurredAt = '2026-12-12T14:00:00Z'
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({
      sessionId: scope.sessionId, game, team: crew, boardId: null,
      hostAccess: {hostSessionId: scope.hostSessionId, expiresAt: new Date(Date.now() + 60000).toISOString()},
    })
    if (url.endsWith('/dashboard')) return Response.json({...scope, phase, teams, counts, standings})
    if (url.endsWith('/log')) return Response.json({...scope, entries: [
      {id: 'one', type: 'submission', teamId: guest.id, team: guest.displayName, score, occurredAt},
      {id: 'two', type: 'opening', teamId: guest.id, team: guest.displayName, score, occurredAt},
      {id: 'start', type: 'start', occurredAt},
    ]})
    if (url.endsWith('/leaderboard')) return Response.json({sessionId: scope.sessionId, phase, standings})
    throw Error(url)
  })
  render(<App />)
  await screen.findByText('Game overview')
  expect(screen.queryByRole('table')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Game log'}))
  const select = await screen.findByRole('combobox', {name: 'Team'})
  expect(within(select).getAllByRole('option').map(o => o.textContent)).toEqual(['All teams', 'Birthday Crew', 'Guests'])
  const log = within(screen.getByRole('list', {name: 'Game log'}))
  log.getByText('Game started')
  fireEvent.change(select, {target: {value: crew.id}})
  screen.getByText('No matching events.')
  fireEvent.change(select, {target: {value: guest.id}})
  expect(log.getAllByRole('listitem')).toHaveLength(2)
  fireEvent.change(screen.getByRole('combobox', {name: 'Event type'}), {target: {value: 'submission'}})
  expect(log.getAllByRole('listitem')).toHaveLength(1)
  const submission = log.getByRole('button', {name: /Photo accepted/})
  fireEvent.click(submission)
  expect(submission.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByRole('combobox', {name: 'Equipo'})
  log.getByText(/Hora del servidor/)
  fireEvent.click(submission)
  expect(submission.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(screen.getByRole('link', {name: 'Posiciones'}))
  await screen.findByRole('table')
})
