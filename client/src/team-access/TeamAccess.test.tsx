// @vitest-environment jsdom
import {emptyScore} from '../board/score.fixture'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('a guest can switch languages, correct their PIN and return in their chosen language', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-GT'])
  let joined = false
  const team = { id: 'guest-id', displayName: 'Party Guests' }
  const context = { team, boardId: 'board-id', sessionId: 'session-id' }
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/boards/board-id')) return Response.json({...context, score: emptyScore, phase: 'playing', spaces: []})
    if (url.endsWith('/session')) return joined ? Response.json(context) : Response.json({ code: 'session_required' }, { status: 401 })
    if (url.endsWith('/teams')) return Response.json({ teams: [{ ...team, alreadyJoined: true }] })
    if (options?.body === JSON.stringify({ pin: '0123' })) {
      joined = true
      return Response.json(context)
    }
    return Response.json({ code: 'invalid_pin' }, { status: 401 })
  })
  const page = render(<App />)
  fireEvent.click(await screen.findByRole('button', {name: /Party Guests.*Ya se unieron/i}))
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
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
