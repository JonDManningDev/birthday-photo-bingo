// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a guest can continue a slow upload beyond five minutes while using another challenge', async () => {
  const session = {sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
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
      expect(options.body).toBe(file)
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
  fireEvent.click(screen.getByRole('link', {name: 'Go back'}))
  await screen.findByText('Meet a guest')
  fireEvent.click(screen.getByRole('link', {name: 'Upload'}))
  fireEvent.change(screen.getByLabelText('Choose from library'), {target: {files: [file]}})
  expect(screen.getByText(file.name)).toBeTruthy()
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
  // Transferring a 30 MiB photo at 96 KiB/s takes 320 seconds.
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
  fireEvent.click(screen.getByRole('link', {name: 'Volver'}))
  fireEvent.click(await screen.findByRole('link', {name: /Con globos.*Subiendo/}))
  releasePut()
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Completa · Procesando'))
  expect(begins).toBe(1)
})

test('a returning guest sees a late photo on the board and in challenge detail', async () => {
  const session = {sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(session)
    : Response.json({...session, score: emptyScore, phase: 'ended', spaces: [{id: 'one', bingoLineKeys: [], position: 1, currentPhotoVersionId: 'accepted',
      processingStatus: 'pending', isScoringEligible: false, challenge: {title: {en: 'Balloon pals', es: 'Con globos'},
        description: {en: 'Meet a guest', es: 'Conoce a alguien'}, artworkKey: 'balloon'}}]}))
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Photo added after game end/}))
  expect(screen.getByRole('status').textContent).toBe('Photo added after game end')
  expect(screen.queryByRole('link', {name: 'Upload'})).toBeNull()
})
