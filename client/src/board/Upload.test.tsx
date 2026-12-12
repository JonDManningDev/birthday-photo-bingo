// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App'
import '../dialog.fixture'
import '../photo-uploads/canvas.fixture'

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a guest can continue a slow upload beyond five minutes while using another challenge', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  const spaces = ['Balloon pals', 'High five'].map((title, i) => ({id: String(i + 1), bingoLineKeys: [], position: i + 1,
    currentPhotoVersionId: null, challenge: {title: {en: title, es: i ? 'Choca esos cinco' : 'Con globos'},
      description: {en: 'Meet a guest', es: 'Conoce a alguien'}, artworkKey: 'balloon'}}))
  let releasePut!: () => void
  let begins = 0
  let transfers = 0
  const file = new File(['image'], 'balloons.heic', {type: 'image/heic'})
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/accept')) {
      expect(options.method).toBe('POST')
      return Response.json({state: 'accepted', photoVersionId: 'version', boardSpaceId: '1',
        attemptId: url.split('/').at(-2), acceptedAt: '2026-12-10T20:00:00Z', isScoringEligible: true})
    }
    if (url.includes('/photo-upload-attempts/')) {
      begins++
      const id = url.split('/').at(-1)
      expect(Object.values(localStorage).some(value => value.includes(id))).toBe(true)
      return Response.json({state: 'upload_required', attemptId: id, uploadUrl: 'https://garage.test/staged'})
    }
    if (url === 'https://garage.test/staged') {
      transfers++
      expect(options.body).not.toBe(file)
      await new Promise<void>((resolve, reject) => {
        releasePut = resolve
        options.signal?.addEventListener('abort', () => reject(options.signal?.reason), {once: true})
      })
      return new Response(null, {status: 200})
    }
    return Response.json({...session, score: emptyScore, spaces, phase: 'playing'})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  expect(screen.getByLabelText('Take a photo').getAttribute('capture')).toBe('environment')
  expect(screen.getByLabelText('Choose from library').hasAttribute('capture')).toBe(false)
  screen.getByText('No image selected')
  expect(screen.getByRole('button', {name: 'Upload'}).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('link', {name: 'Go back'}))
  await screen.findByText('Meet a guest')
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  fireEvent.change(screen.getByLabelText('Choose from library'), {target: {files: [file]}})
  screen.getByText('Selected image: ' + file.name)
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
  screen.getByText('Selected image: ' + file.name)
  fireEvent.click(screen.getByRole('link', {name: 'Go back'}))
  await screen.findByText('Meet a guest')
  expect(screen.queryByRole('link', {name: 'Go back'})).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
  screen.getByText('Selected image: ' + file.name)
  expect(begins).toBe(0)
  vi.useFakeTimers()
  // Node's native AbortSignal clock runs outside the simulated browser clock.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(milliseconds => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), milliseconds)
    return controller.signal
  })
  await act(async () => { fireEvent.click(screen.getByRole('button', {name: 'Upload'})) })
  expect(releasePut).toBeTypeOf('function')
  // A slow transfer can outlast the initial signed grant.
  await act(async () => { await vi.advanceTimersByTimeAsync(320_000) })
  vi.useRealTimers()
  expect(screen.getByRole('status').textContent).toBe('Uploading')
  await act(async () => { fireEvent(window, new Event('pageshow')) })
  expect(transfers).toBe(1)
  expect(begins).toBe(1)
  fireEvent.click(screen.getByRole('link', {name: 'Board'}))
  fireEvent.click(await screen.findByRole('link', {name: /High five.*Incomplete/}))
  expect(screen.getByRole('heading', {name: 'High five'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(screen.getByRole('button', {name: 'Cerrar'}))
  fireEvent.click(await screen.findByRole('link', {name: /Con globos.*Subiendo/}))
  releasePut()
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Completa · Procesando'))
  expect(begins).toBe(1)
})

test('a teammate completing a space takes precedence over an unsent draft', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let accepted = false
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(session)
    : Response.json({...session, score: emptyScore, phase: 'playing', spaces: [{
      id: 'one', bingoLineKeys: [], position: 1, currentPhotoVersionId: accepted ? 'version' : null,
      processingStatus: accepted ? 'pending' : null, challenge: {title: {en: 'Balloon pals', es: 'Con globos'},
        description: {en: 'Meet a guest', es: 'Conoce a alguien'}, artworkKey: 'balloon'},
    }]}))
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  fireEvent.change(screen.getByLabelText('Choose from library'), {target: {files: [new File(['image'], 'draft.jpg')]}})
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  await screen.findByRole('link', {name: /Balloon pals.*Incomplete/})
  accepted = true
  fireEvent(window, new Event('online'))
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Processing/}))
  screen.getByText('Meet a guest')
  expect(screen.queryByLabelText('Choose from library')).toBeNull()
  expect(screen.queryByRole('link', {name: 'Upload'})).toBeNull()
})

test('a returning guest sees a late photo on the board and in challenge detail', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(session)
    : Response.json({...session, score: emptyScore, phase: 'ended', spaces: [{id: 'one', bingoLineKeys: [], position: 1, currentPhotoVersionId: 'accepted',
      processingStatus: 'pending', isScoringEligible: false, challenge: {title: {en: 'Balloon pals', es: 'Con globos'},
        description: {en: 'Meet a guest', es: 'Conoce a alguien'}, artworkKey: 'balloon'}}]}))
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Photo added after game end/}))
  expect(screen.getAllByRole('status').map(node => node.textContent)).toContain('Photo added after game end')
  expect(screen.queryByRole('link', {name: 'Upload'})).toBeNull()
})

test('the acceptance receipt updates totals and line highlights while the board read is still pending', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  const spaces = ['Balloon pals', 'High five', 'Birthday wish', 'Party hats'].map((title, i) => ({
    id: String(i + 1), bingoLineKeys: [], position: i + 1, currentPhotoVersionId: i ? 'v' + i : null,
    challenge: {title: {en: title, es: title}, description: {en: 'Smile', es: 'Sonríe'}, artworkKey: 'camera'},
  }))
  let accepted = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/boards/board')) {
      if (accepted) return new Promise<Response>(() => {})
      return Response.json({...session, score: emptyScore, spaces, phase: 'playing'})
    }
    if (url.endsWith('/accept')) {
      accepted = true
      return Response.json({state: 'accepted', attemptId: url.split('/').at(-2), boardSpaceId: '1',
        photoVersionId: 'new', acceptedAt: '2026-12-10T20:00:00Z', isScoringEligible: true,
        score: {eventId: 'play', lineKeys: ['row_1'], bingoCounts: [1], milestones: [1],
          pointsEarned: 2, bingoCount: 1, bonusPoints: 1, totalPoints: 2}})
    }
    return Response.json({state: 'staged', attemptId: url.split('/').at(-1)})
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Incomplete/}))
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  fireEvent.change(screen.getByLabelText('Choose from library'), {target: {files: [new File(['bytes'], 'a.jpg')]}})
  fireEvent.click(screen.getByRole('button', {name: 'Upload'}))
  await waitFor(() => expect(accepted).toBe(true))
  expect(screen.getByText('2 points')).toBeTruthy()
  expect(screen.getAllByRole('link', {name: /Bingo, row 1/, hidden: true})).toHaveLength(4)
})

test.each([
  ['pre-upgrade', 'bingo.attempt.', false],
  ['current', 'bingo.attempt.v2.', true],
] as const)('a %s lost reply recovers without replacing a newer board total', async (_version, prefix, celebrate) => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  const attemptKey = prefix + 'party.team.device.one'
  localStorage.setItem(attemptKey, 'original')
  history.replaceState(null, '', '/?game=party')
  const score = {bingoCount: 3, bonusPoints: 3, totalPoints: 6, lineKeys: ['row_1', 'row_2', 'column_4']}
  const spaces = [{id: 'one', position: 1, currentPhotoVersionId: 'v', bingoLineKeys: ['row_1'], processingStatus: 'ready',
    challenge: {title: {en: 'Balloon pals', es: 'Con globos'}, description: {en: 'Smile', es: 'Sonríe'}, artworkKey: 'camera'}}]
  let reads = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/board')) {
      if (++reads > 1) return new Promise<Response>(() => {})
      return Response.json({...session, score, spaces, phase: 'playing'})
    }
    return Response.json({state: 'accepted', attemptId: 'original', boardSpaceId: 'one', photoVersionId: 'v',
      acceptedAt: '2026-12-10T20:00:00Z', isScoringEligible: true, score: {eventId: 'play', lineKeys: ['row_1'],
        bingoCounts: [1], milestones: [1], pointsEarned: 2, bingoCount: 1, bonusPoints: 1, totalPoints: 2}})
  })
  render(<App />)
  await waitFor(() => expect(reads).toBe(2))
  expect(screen.getByText('6 points')).toBeTruthy()
  expect(screen.getByText('3 bingos')).toBeTruthy()
  if (celebrate) expect(screen.getByRole('dialog', {name: '1st bingo!'})).toBeTruthy()
  else expect(screen.queryByRole('dialog')).toBeNull()
  expect(localStorage.getItem(attemptKey)).toBeNull()
})
