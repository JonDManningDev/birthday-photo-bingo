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
