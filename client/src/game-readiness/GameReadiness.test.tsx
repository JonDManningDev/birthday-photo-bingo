// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {GameReadiness} from './GameReadiness'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
