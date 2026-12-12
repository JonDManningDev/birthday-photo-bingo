// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {GameReadiness} from './GameReadiness'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test.each([
  ['en', 'Review & start', 'Start game', 'You can start before any guests arrive.', /Couldn’t confirm Start/],
  ['es', 'Revisar e iniciar', 'Iniciar juego', 'Puedes iniciar antes de que lleguen los invitados.', /No se pudo confirmar el inicio/],
] as const)('Host only can confirm an empty roster and retry after a team arrives in %s',
  async (language, review, start, guidance, error) => {
    const scope = {gameId: 'game', sessionId: 'team', hostSessionId: 'host'}
    const teams = [{id: 'crew', displayName: 'Family', isHostTeam: true, hasPin: false, competes: false}]
    const attempts: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
      if (url.endsWith('/start')) {
        attempts.push(JSON.parse(String(options.body)))
        if (attempts.length === 1) throw new TypeError('offline')
        return Response.json({...scope, startedAt: '2026-12-12T14:00:00Z'})
      }
      return Response.json({...scope, phase: 'before_start', teams, competitorCount: teams.length - 1,
        challengeCount: 16, requiredCount: 1, targetSize: 16, blockers: [], hostTeamCompetes: false})
    })
    const restoreSession = vi.fn()
    render(<GameReadiness scope={scope} phase="before_start" language={language}
      closeHost={vi.fn()} restoreSession={restoreSession} observePhase={vi.fn()} />)
    const button = await screen.findByRole('button', {name: review})
    screen.getByRole('heading').scrollIntoView = vi.fn()
    fireEvent.click(button)
    screen.getByText(guidance, {exact: false})
    fireEvent.click(screen.getByRole('button', {name: start}))
    expect((await screen.findByRole('alert')).textContent).toMatch(error)
    teams.push({id: 'guests', displayName: 'Cousins', isHostTeam: false, hasPin: true, competes: true})
    fireEvent(window, new Event('online'))
    await screen.findByText('Cousins')
    fireEvent.click(screen.getByRole('button', {name: start}))
    await waitFor(() => expect(restoreSession).toHaveBeenCalledOnce())
    expect(attempts).toEqual([{hostTeamCompetes: false}, {hostTeamCompetes: false}])
  })

test('review shows only the confirmed participation choice after a failed save and retry', async () => {
  const scope = {gameId: 'game', sessionId: 'team', hostSessionId: 'host'}
  const saved = {...scope, phase: 'before_start', teams: [], competitorCount: 2, challengeCount: 16,
    requiredCount: 1, targetSize: 16, blockers: [], hostTeamCompetes: true}
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  let retry = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/participation')) {
      if (!retry) return pending
      saved.hostTeamCompetes = false
      saved.competitorCount = 1
    }
    return Response.json(saved)
  })
  render(<GameReadiness scope={scope} phase="before_start" language="en"
    closeHost={vi.fn()} restoreSession={vi.fn()} observePhase={vi.fn()} />)
  const only = await screen.findByRole('radio', {name: 'Host only'})
  const review = screen.getByRole('button', {name: 'Review & start'})
  fireEvent.click(only)
  expect(review.hasAttribute('disabled')).toBe(true)
  expect(screen.getByText('Saving choice…').getAttribute('aria-hidden')).toBe('false')
  finish(Response.json({}, {status: 503}))
  await screen.findByRole('alert')
  screen.getByRole('radio', {name: 'Host and play', checked: true})
  retry = true
  fireEvent.click(only)
  await waitFor(() => expect(review.hasAttribute('disabled')).toBe(false))
  expect(screen.queryByRole('alert')).toBeNull()
  const heading = screen.getByRole('heading')
  heading.scrollIntoView = vi.fn()
  fireEvent.click(review)
  expect(screen.queryByRole('radio')).toBeNull()
  screen.getByText(/Host only/)
  screen.getByText(/locks the host team/)
  expect(screen.queryByText('Host and play')).toBeNull()
})
