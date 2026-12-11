// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'

const game = '00000000-0000-4000-8000-000000000001'
const session = {sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
const space = {id: 'one', bingoLineKeys: [], currentPhotoVersionId: null, pendingAttemptId: null,
  challenge: {title: {en: 'Balloon pals', es: 'Con globos'}, description: {en: 'Pose', es: 'Posa'}, artworkKey: 'balloon'}}
const key = 'bingo.attempt.' + game + '.team.device.one'
const receipt = {state: 'accepted', attemptId: 'original', photoVersionId: 'version', boardSpaceId: 'one', isScoringEligible: true}

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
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
        expect(options.body).toBe(file)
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
    return Response.json({state: 'upload_required', attemptId: 'original', uploadUrl: 'https://storage.test/upload'})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Select or retake/}))
  fireEvent.click(screen.getByRole('link', {name: 'Select or retake photo'}))
  await selectPhoto(new File(['bad'], 'photo.jpeg'))
  expect((await screen.findByRole('alert')).textContent).toMatch(/image could not be opened/)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  expect(screen.getByRole('alert').textContent).toMatch(/No se pudo abrir la imagen/)
  expect(screen.queryByRole('button', {name: 'Reintentar subida'})).toBeNull()
  expect(calls).toEqual(['GET original', 'GET original', 'PUT original', 'PUT upload', 'POST accept'])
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
    if (accepting) return files.at(-1) === invalid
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
  expect(files).toEqual([invalid, replacement])
  expect(ids[1]).not.toBe(ids[0])
  expect(ids[2]).toBe(ids[1])
})

test('polls a pending preview while visible, checks once on return, and stops after readiness', async () => {
  let reads = 0
  let ready = false
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    reads++
    if (new Headers(options.headers).get('If-None-Match') === '"pending"' && !ready) return new Response(null, {status: 304})
    return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [{...space, currentPhotoVersionId: 'accepted',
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

