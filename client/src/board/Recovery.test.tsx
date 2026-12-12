// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import {App} from '../App'
import '../dialog.fixture'
import '../photo-uploads/canvas.fixture'

const game = 'party'
const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
const space = {id: 'one', bingoLineKeys: [], currentPhotoVersionId: null, pendingAttemptId: null,
  challenge: {title: {en: 'Balloon pals', es: 'Con globos'}, description: {en: 'Pose', es: 'Posa'}, artworkKey: 'balloon'}}
const key = 'bingo.attempt.v2.' + game + '.team.device.one'
const receipt = {state: 'accepted', attemptId: 'original', photoVersionId: 'version', boardSpaceId: 'one', isScoringEligible: true,
  score: {eventId: 'event', lineKeys: [], bingoCounts: [], milestones: [], pointsEarned: 0, bingoCount: 0, bonusPoints: 0, totalPoints: 0}}

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a missed multi-line award appears once on recovery even if a stale attempt is retried on reopening', async () => {
  const score = {eventId: 'award', lineKeys: ['column_1', 'diagonal_up'], bingoCounts: [5, 6], milestones: [6],
    pointsEarned: 3, bingoCount: 6, bonusPoints: 5, totalPoints: 11}
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
    return Response.json({...receipt, score})
  })
  localStorage.setItem(key, 'original')
  const app = render(<App />)
  const popup = await screen.findByRole('dialog', {name: '5th and 6th bingos!'})
  expect(popup.textContent).toContain('+2 line points')
  expect(popup.textContent).toContain('+1 bonus point for reaching the 6th bingo first')
  fireEvent.click(screen.getByRole('button', {name: 'Keep playing'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  app.unmount()
  localStorage.setItem(key, 'original')
  render(<App />)
  await screen.findByRole('link', {name: /Balloon pals.*Complete · Processing/})
  expect(screen.queryByRole('dialog')).toBeNull()
})

test.each([false, true])('a receipt arriving in the background waits for a visible page (discarded: %s)', async discarded => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  localStorage.setItem(key, 'original')
  let respond!: () => void
  let firstRead = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
    if (firstRead) {
      firstRead = false
      await new Promise<void>(resolve => { respond = resolve })
    }
    return Response.json({...receipt, score: {eventId: 'first', lineKeys: ['row_1'], bingoCounts: [1], milestones: [1],
      pointsEarned: 2, bingoCount: 1, bonusPoints: 1, totalPoints: 2}})
  })
  const page = render(<App />)
  await screen.findByRole('link', {name: /Uploading/})
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  await act(async () => respond())
  expect(screen.queryByRole('dialog')).toBeNull()
  if (discarded) page.unmount()
  visibility.mockReturnValue('visible')
  if (discarded) render(<App />)
  else fireEvent(document, new Event('visibilitychange'))
  await screen.findByRole('dialog', {name: '1st bingo!'})
  fireEvent.click(screen.getByRole('button', {name: 'Keep playing'}))
  cleanup()
  render(<App />)
  await screen.findByRole('link', {name: /Balloon pals/})
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('reopening with two recovered awards only replays the one still waiting to appear', async () => {
  localStorage.setItem(key, 'first')
  localStorage.setItem(key.replace('.one', '.two'), 'second')
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing',
      spaces: [space, {...space, id: 'two'}]})
    const first = url.endsWith('/first')
    const count = first ? 1 : 2
    return Response.json({...receipt, attemptId: first ? 'first' : 'second', boardSpaceId: first ? 'one' : 'two',
      score: {eventId: 'event-' + count, lineKeys: ['row_' + count], bingoCounts: [count], milestones: [count],
        pointsEarned: 2, bingoCount: count, bonusPoints: count, totalPoints: count * 2}})
  })
  const app = render(<App />)
  await waitFor(() => expect(screen.getAllByRole('link', {name: /Complete · Processing/})).toHaveLength(2))
  expect(screen.getByRole('dialog').textContent).toContain('1st bingo!')
  app.unmount()
  render(<App />)
  await screen.findByRole('dialog', {name: '2nd bingo!'})
  fireEvent.click(screen.getByRole('button', {name: 'Keep playing'}))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test.each([
  ['en', false, '1st bingo!', '+1 line point', 'Keep playing'],
  ['es', false, '¡Bingo! 1.º', '+1 punto por línea', 'Seguir jugando'],
  ['en', true, '2nd and 3rd bingos!', '+2 bonus points for reaching the 2nd and 3rd bingos first', 'Keep playing'],
  ['es', true, '¡Bingo! 2.º y 3.º', '+2 puntos extra por ser los primeros en lograr los bingos 2.º y 3.º', 'Seguir jugando'],
] as const)('an accepted play appears over the leaderboard in %s (multiple lines %s)', async (language, multiple, title, points, action) => {
  let accept!: () => void
  const score = multiple
    ? {eventId: 'hats', lineKeys: ['row_2', 'column_4'], bingoCounts: [2, 3], milestones: [2, 3], pointsEarned: 4,
      bingoCount: 3, bonusPoints: 3, totalPoints: 6}
    : {eventId: 'first', lineKeys: ['row_1'], bingoCounts: [1], milestones: [], pointsEarned: 1,
      bingoCount: 1, bonusPoints: 0, totalPoints: 1}
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
    if (url.endsWith('/leaderboard')) return Response.json({sessionId: session.sessionId, phase: 'playing',
      standings: [{...session.team, bingoCount: 0, bonusPoints: 0, totalPoints: 0, rank: 1}]})
    if (!url.endsWith('/accept')) return Response.json({state: 'staged', attemptId: url.split('/').at(-1)})
    await new Promise<void>(resolve => { accept = resolve })
    return Response.json({...receipt, attemptId: url.split('/').at(-2), score})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals/}))
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  await selectPhoto(new File(['image'], 'photo.jpeg'))
  fireEvent.click(screen.getByRole('link', {name: 'Leaderboard'}))
  if (language === 'es') fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  const table = await screen.findByRole('table')
  await act(async () => accept())
  const popup = screen.getByRole('dialog', {name: title})
  expect(popup.textContent).toContain(points)
  if (!multiple) expect(popup.textContent).not.toMatch(/bonus|extra/)
  fireEvent.click(screen.getByRole('button', {name: action}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('table')).toBe(table)
  expect(location.hash).toBe('#view=leaderboard')
})

test('reopening after a lost acceptance reply recovers the original receipt without another transfer', async () => {
  localStorage.setItem(key, 'original')
  const attempts: string[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
    attempts.push((options.method ?? 'GET') + ' ' + url.split('/').at(-1))
    return Response.json(receipt)
  })
  render(<App />)
  await screen.findByRole('link', {name: /Balloon pals.*Complete · Processing/})
  expect(attempts).toEqual(['GET original'])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(localStorage.getItem(key)).toBeNull()
})

test('expiry during recovery clears the private board even when the team picker cannot load', async () => {
  let expired = false
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    if (url.endsWith('/session')) return expired
      ? Response.json({code: 'session_expired'}, {status: 401}) : Response.json(session)
    if (url.endsWith('/teams')) throw new TypeError('offline')
    return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
  })
  render(<App />)
  await screen.findByRole('link', {name: /Balloon pals/})
  expired = true
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(calls.some(url => url.endsWith('/teams'))).toBe(true))
  expect(screen.queryByRole('link', {name: /Balloon pals/})).toBeNull()
  expect(screen.getByRole('alert').textContent).toMatch(/reach the game/)
})

async function selectPhoto(file: File) {
  fireEvent.change(screen.getByLabelText('Choose from library'), {target: {files: [file]}})
  fireEvent.click(screen.getByRole('button', {name: 'Upload'}))
  await waitFor(() => expect(location.hash).toBe('#space=one'))
}

test.each(['begin', 'accept', 'database rollback', 'expired URL', 'already staged'])(
  'recovers from %s using the original attempt and only sends bytes when required', async fault => {
    const file = new File(['picker bytes'], 'original.jpeg', {type: 'image/jpeg'})
    const operations: string[] = []
    const ids = new Set<string>()
    let staged = false
    let accepted = false
    let interrupted = false
    vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
      if (url.endsWith('/session')) return Response.json(session)
      if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
      if (url === 'https://storage.test/upload') {
        operations.push('bytes')
        expect(options.body).not.toBe(file)
        if (!interrupted && fault === 'expired URL') {
          interrupted = true
          return new Response(null, {status: 400})
        }
        staged = true
        return new Response(null)
      }
      const accept = url.endsWith('/accept')
      const id = url.split('/').at(accept ? -2 : -1)!
      ids.add(id)
      if (accept) {
        operations.push('accept')
        if (fault === 'database rollback' && !interrupted) {
          interrupted = true
          return Response.json({code: 'unavailable'}, {status: 503})
        }
        accepted = true
        if (fault === 'accept' && !interrupted) {
          interrupted = true
          throw new TypeError('Lost reply')
        }
        return Response.json({...receipt, attemptId: id})
      }
      if (options.method === 'PUT') {
        operations.push('begin')
        if (fault === 'already staged') return Response.json({state: 'staged', attemptId: id})
        if (fault === 'begin' && !interrupted) {
          interrupted = true
          throw new TypeError('Lost reply')
        }
        return Response.json({state: 'upload_required', attemptId: id, uploadUrl: 'https://storage.test/upload'})
      }
      operations.push('status')
      return Response.json(accepted ? {...receipt, attemptId: id} : {state: staged ? 'staged' : 'upload_required', attemptId: id})
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
    fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
    await selectPhoto(file)
    if (fault !== 'expired URL' && fault !== 'already staged') {
      const retry = await screen.findByRole('button', {name: 'Retry upload'})
      if (fault === 'begin') fireEvent(window, new Event('online'))
      else fireEvent.click(retry)
    }
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Complete · Processing'))
    expect(ids.size).toBe(1)
    const expected = {
      'already staged': ['begin', 'accept'],
      'begin': ['begin', 'status', 'begin', 'bytes', 'accept'],
      'accept': ['begin', 'bytes', 'accept', 'status'],
      'database rollback': ['begin', 'bytes', 'accept', 'status', 'accept'],
      'expired URL': ['begin', 'bytes', 'status', 'begin', 'bytes', 'accept'],
    }
    expect(operations).toEqual(expected[fault as keyof typeof expected])
  },
)

test.each([true, false])('restores the server attempt and accepts reselection with storage available: %s', async storageAvailable => {
  localStorage.setItem(key.replace('device', 'other-device'), 'private-to-another-device')
  if (!storageAvailable) {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new DOMException('Storage unavailable') })
    }
  }
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [{...space, pendingAttemptId: 'original'}]})
    calls.push((options.method ?? 'GET') + ' ' + url.split('/').at(-1))
    if (url.endsWith('/accept')) return Response.json({code: 'invalid_image'}, {status: 422})
    if (url === 'https://storage.test/upload') return new Response(null)
    return Response.json({state: 'upload_required', attemptId: url.split('/').at(-1), uploadUrl: 'https://storage.test/upload'})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Select or retake/}))
  fireEvent.click(screen.getByRole('link', {name: 'Select or retake photo'}))
  await selectPhoto(new File(['bad'], 'photo.jpeg'))
  expect((await screen.findByRole('alert')).textContent).toMatch(/image could not be opened/)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  expect(screen.getByRole('alert').textContent).toMatch(/No se pudo abrir la imagen/)
  expect(screen.queryByRole('button', {name: 'Reintentar subida'})).toBeNull()
  expect(calls).toEqual(['GET original', expect.stringMatching(/^PUT [a-f0-9-]+$/), 'PUT upload', 'POST accept'])
})

test('a new selection after image rejection survives a lost begin reply', async () => {
  const files: Blob[] = []
  const ids: string[] = []
  const invalid = new File(['invalid'], 'bad.jpeg')
  const replacement = new File(['new photo'], 'valid.jpeg')
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [space]})
    if (url === 'https://storage.test/photo') {
      files.push(options.body as Blob)
      return new Response(null)
    }
    const accepting = url.endsWith('/accept')
    const id = url.split('/').at(accepting ? -2 : -1)!
    if (accepting) return files.length === 1
      ? Response.json({code: 'invalid_image'}, {status: 422}) : Response.json({...receipt, attemptId: id})
    if (options.method === 'PUT') {
      ids.push(id)
      if (ids.length === 2) throw new TypeError('Lost begin reply')
      return Response.json({state: 'upload_required', attemptId: id, uploadUrl: 'https://storage.test/photo'})
    }
    return Response.json({state: id === ids[0] ? 'staged' : 'upload_required', attemptId: id})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals/}))
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  await selectPhoto(invalid)
  fireEvent.click(await screen.findByRole('link', {name: 'Select or retake photo'}))
  await selectPhoto(replacement)
  fireEvent.click(await screen.findByRole('button', {name: 'Retry upload'}))
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Complete · Processing'))
  expect(files).toHaveLength(2)
  expect(files[0]).not.toBe(invalid)
  expect(files[1]).not.toBe(replacement)
  expect(ids[1]).not.toBe(ids[0])
  expect(ids[2]).toBe(ids[1])
})

test('after End polls a pending preview while visible, checks once on return, and stops after readiness', async () => {
  const finalSession = {...session, game: {id: 'party', phase: 'ended'}}
  let reads = 0
  let ready = false
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(finalSession)
    reads++
    if (new Headers(options.headers).get('If-None-Match') === '"pending"' && !ready) return new Response(null, {status: 304})
    return Response.json({...finalSession, score: emptyScore, phase: 'ended', spaces: [{...space, currentPhotoVersionId: 'accepted',
      processingStatus: ready ? 'ready' : 'pending'}]}, {headers: {etag: ready ? '"ready"' : '"pending"'}})
  })
  vi.useFakeTimers()
  await act(async () => { render(<App />) })
  const tile = screen.getByRole('link', {name: /Balloon pals.*Processing/})
  await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
  expect(reads).toBe(2)
  expect(screen.getByRole('link', {name: /Balloon pals.*Processing/})).toBe(tile)
  await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
  expect(reads).toBe(3)
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  await act(async () => { await vi.advanceTimersByTimeAsync(18000) })
  expect(reads).toBe(3)
  ready = true
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(reads).toBe(4)
  await act(async () => { await vi.advanceTimersByTimeAsync(18000) })
  expect(reads).toBe(4)
})
