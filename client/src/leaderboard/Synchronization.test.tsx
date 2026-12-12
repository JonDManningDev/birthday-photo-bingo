// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App'
import type { TeamBoard } from '../board/api'
import { emptyScore } from '../board/score.fixture'

const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
const board = {...session, score: emptyScore, phase: 'playing', spaces: []}
const standings = [{...session.team, bingoCount: 1, bonusPoints: 1, totalPoints: 2, rank: 1}]
const current = {sessionId: session.sessionId, phase: 'playing', standings}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  history.replaceState(null, '', '/')
})

test('visible standings poll conditionally every five seconds and stop when hidden or away', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const validators: (string | null)[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) return Response.json(board)
    if (url.endsWith('/phase')) return Response.json({phase: 'playing'}, {headers: {'X-Team-Session': 'device'}})
    validators.push(new Headers(options.headers).get('If-None-Match'))
    if (validators.length === 1) return Response.json(current, {headers: {ETag: '"first"'}})
    return new Response(null, {status: 304})
  })
  render(<App />)
  await screen.findByText('0 points')
  vi.useFakeTimers()
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Leaderboard'})) })
  const table = screen.getByRole('table')
  await advance(4999)
  expect(validators).toEqual([null])
  await advance(1)
  expect(validators).toEqual([null, '"first"'])
  expect(screen.getByRole('table')).toBe(table)
  expect(screen.queryByRole('alert')).toBeNull()
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  await advance(30000)
  expect(validators).toHaveLength(2)
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(validators).toHaveLength(3)
  await act(async () => { fireEvent(window, new Event('online')) })
  expect(validators).toEqual([null, '"first"', '"first"', '"first"'])
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Board'})) })
  await advance(30000)
  expect(validators).toHaveLength(4)
})

test('failed updates keep the last standings, back off, and recover on localized retry', async () => {
  history.replaceState(null, '', '/?game=party#view=leaderboard')
  let reads = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) return Response.json(board)
    reads++
    if (reads === 2 || reads === 3) return Response.json({code: 'unavailable'}, {status: 503})
    return Response.json({...current, standings: reads === 1 ? standings :
      [{...standings[0], bingoCount: 2, bonusPoints: 2, totalPoints: 4}]})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  await advance(5000)
  expect(screen.getByRole('button', {name: 'Try again'})).toBeTruthy()
  expect(screen.getByRole('cell', {name: '2'})).toBeTruthy()
  await advance(9999)
  expect(reads).toBe(2)
  await advance(1)
  expect(reads).toBe(3)
  await advance(19999)
  expect(reads).toBe(3)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  await act(async () => { fireEvent.click(screen.getByRole('button', {name: 'Volver a intentar'})) })
  expect(screen.getByRole('cell', {name: '4'})).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  await advance(5000)
  expect(reads).toBe(5)
})

test('after End standings stay still until a guest requests an update or returns to the page', async () => {
  history.replaceState(null, '', '/?game=party#view=leaderboard')
  let reads = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) return Response.json({...board, phase: 'ended'})
    reads++
    if (reads === 3) return new Response(null, {status: 304})
    return Response.json({...current, phase: reads === 1 ? 'playing' : 'ended'}, {headers: {ETag: '"final"'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  await advance(5000)
  await act(async () => { fireEvent(window, new Event('online')) })
  await advance(60000)
  expect(reads).toBe(2)
  expect(screen.getByRole('button', {name: 'Refresh'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  await act(async () => { fireEvent.click(screen.getByRole('button', {name: 'Actualizar'})) })
  await advance(60000)
  expect(reads).toBe(3)
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Tablero'})) })
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Posiciones'})) })
  expect(reads).toBe(4)
})

test('teammates catch up on board re-entry, foreground and reconnect without awards or idle polling', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const validators: (string | null)[] = []
  let score: TeamBoard['score'] = emptyScore
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/leaderboard')) return Response.json(current)
    if (url.endsWith('/phase')) return Response.json({phase: 'playing'}, {headers: {'X-Team-Session': 'device'}})
    validators.push(new Headers(options.headers).get('If-None-Match'))
    return Response.json({...board, score}, {headers: {etag: '"' + score.totalPoints + '"'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  await advance(60000)
  expect(validators).toEqual([null])
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Leaderboard'})) })
  score = {lineKeys: ['row_1'], totalPoints: 2, bingoCount: 1, bonusPoints: 1}
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Board'})) })
  expect(validators).toEqual([null, '"0"'])
  expect(screen.getByText('2 points')).toBeTruthy()
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  score = {lineKeys: ['row_1', 'row_2'], totalPoints: 3, bingoCount: 2, bonusPoints: 1}
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(screen.getByText('3 points')).toBeTruthy()
  score = {lineKeys: ['row_1', 'row_2', 'column_4'], totalPoints: 4, bingoCount: 3, bonusPoints: 1}
  await act(async () => { fireEvent(window, new Event('online')) })
  expect(screen.getByText('4 points')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  await advance(60000)
  expect(validators).toEqual([null, '"0"', '"2"', '"3"'])
})

test('an offline return still gives standings a retry and resumes polling when service recovers', async () => {
  history.replaceState(null, '', '/?game=party#view=leaderboard')
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let offline = false
  let reads = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (offline) throw new TypeError('offline')
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) return Response.json(board)
    reads++
    return Response.json(current)
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  offline = true
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(screen.queryByRole('button', {name: 'Try again'})).toBeTruthy()
  offline = false
  await advance(10000)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(reads).toBe(2)
})

test('a visible lobby catches Start without another PIN and resolves the issued board', async () => {
  const requests: string[] = []
  let started = false
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url.split('/').at(-1)!)
    if (url.endsWith('/session')) return Response.json(started ? session :
      {...session, boardId: null, game: {id: 'party', phase: 'before_start'}})
    if (url.endsWith('/phase')) return Response.json({phase: 'playing', startedAt: new Date().toISOString(), endedAt: null}, {headers: {'X-Team-Session': 'device'}})
    if (url.endsWith('/board')) return Response.json(board)
    throw Error('Unexpected request')
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  screen.getByRole('heading', {name: 'Waiting for the host'})
  started = true
  await advance(4999)
  expect(requests).toEqual(['session'])
  await advance(1)
  expect(requests).toEqual(['session', 'phase', 'session', 'board'])
  screen.getByText('0 points')
})

test('the board checks only phase every fifteen seconds, retains its tiles on 304 and announces End', async () => {
  const tags: (string | null)[] = []
  let boards = 0
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) {
      boards++
      return Response.json(board)
    }
    if (!url.endsWith('/phase')) throw Error('Unexpected request')
    tags.push(new Headers(options.headers).get('If-None-Match'))
    if (tags.length === 2) return new Response(null, {status: 304})
    const ended = tags.length > 2
    return Response.json({phase: ended ? 'ended' : 'playing', startedAt: '2026-12-12T00:00:00Z',
      endedAt: ended ? '2026-12-12T01:00:00Z' : null},
    {headers: {ETag: ended ? '"final"' : '"playing"', 'X-Team-Session': 'device'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  const progress = screen.getByRole('progressbar')
  await advance(14999)
  expect(tags).toHaveLength(0)
  await advance(1)
  expect(tags).toEqual([null])
  await advance(15000)
  expect(screen.getByRole('progressbar')).toBe(progress)
  screen.getByText('Playing')
  await advance(15000)
  screen.getByText('Game ended')
  screen.getByText(/no more points/i)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  screen.getByText(/sin sumar puntos/i)
  await advance(60000)
  expect(tags).toEqual([null, '"playing"', '"playing"'])
  expect(boards).toBe(1)
})

test('a host without a board follows status and picks up End from visible standings', async () => {
  let polls = 0
  let boardReads = 0
  let ended = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json({...session, boardId: null, team: {...session.team, isHostTeam: true}})
    if (url.endsWith('/leaderboard')) return Response.json({...current, phase: ended ? 'ended' : 'playing'})
    if (url.endsWith('/phase')) {
      polls++
      return Response.json({phase: 'playing'}, {headers: {'X-Team-Session': 'device'}})
    }
    boardReads++
    throw Error('Unexpected request')
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  screen.getByRole('heading', {name: 'Game status'})
  screen.getByText('Playing')
  await advance(15000)
  expect(polls).toBe(1)
  await act(async () => { fireEvent.click(screen.getByRole('link', {name: 'Leaderboard'})) })
  await advance(30000)
  expect(polls).toBe(1)
  ended = true
  await advance(5000)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(screen.getByRole('link', {name: 'Estado'}))
  screen.getByText('Juego terminado')
  await advance(30000)
  expect(polls).toBe(1)
  expect(boardReads).toBe(0)
})

test('lobby retries with backoff, keeps the team visible and drops access on expiry', async () => {
  let polls = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return polls >= 3
      ? Response.json({code: 'session_expired'}, {status: 401})
      : Response.json({...session, game: {id: 'party', phase: 'before_start'}, boardId: null})
    if (url.endsWith('/teams')) return Response.json({teams: [], phase: 'before_start', canCreateTeam: true, canClaimHost: true})
    if (url.endsWith('/phase')) {
      polls++
      if (polls === 3) return Response.json({code: 'session_expired'}, {status: 401})
    }
    throw new TypeError('offline')
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  await advance(5000)
  screen.getByRole('alert')
  screen.getByRole('heading', {name: 'Party Guests'})
  await advance(9999)
  expect(polls).toBe(1)
  await advance(1)
  await advance(19999)
  expect(polls).toBe(2)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  await act(async () => { fireEvent.click(screen.getByRole('button', {name: 'Volver a intentar'})) })
  screen.getByText(/Tu sesión terminó/)
  expect(screen.queryByText('Party Guests')).toBeNull()
})

test('a hidden lobby suspends checks, revalidates once on return and catches a missed game on reconnect', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const requests: string[] = []
  let ended = false
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url.split('/').at(-1)!)
    if (url.endsWith('/session')) return Response.json(ended
      ? {...session, game: {id: 'party', phase: 'ended'}}
      : {...session, game: {id: 'party', phase: 'before_start'}, boardId: null})
    if (url.endsWith('/board')) return Response.json({...board, phase: 'ended'})
    return Response.json({phase: 'before_start'}, {headers: {'X-Team-Session': 'device'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  fireEvent(window, new Event('online'))
  await advance(30000)
  expect(requests).toEqual(['session'])
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(requests).toEqual(['session', 'session'])
  await advance(5000)
  expect(requests).toEqual(['session', 'session', 'phase'])
  ended = true
  await act(async () => { fireEvent(window, new Event('online')) })
  screen.getByText('Game ended')
  await advance(30000)
  expect(requests).toEqual(['session', 'session', 'phase', 'session', 'board'])
})

test('a lost session response at Start retries board resolution without another PIN', async () => {
  let sessions = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) {
      sessions++
      if (sessions === 1) return Response.json({...session, game: {id: 'party', phase: 'before_start'}, boardId: null})
      if (sessions === 2) throw new TypeError('offline')
      return Response.json(session)
    }
    if (url.endsWith('/board')) return Response.json(board)
    return Response.json({phase: 'playing'}, {headers: {'X-Team-Session': 'device', ETag: '"started"'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  await advance(5000)
  screen.getByRole('alert')
  screen.getByRole('heading', {name: 'Party Guests'})
  await advance(10000)
  screen.getByText('0 points')
  expect(sessions).toBe(3)
})
