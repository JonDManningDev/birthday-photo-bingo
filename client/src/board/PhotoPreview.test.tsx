// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import { App } from '../App'

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
  localStorage.clear()
  vi.unstubAllGlobals()
})

test('opens the accepted thumbnail in both languages and renews a failed large-image grant', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let grants = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (url.endsWith('/photos/version/thumbnail')) return Response.json({url: '/image/small'})
    if (url.endsWith('/photos/version/large')) return Response.json({url: '/image/large-' + ++grants})
    return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [{id: 'one', bingoLineKeys: [], position: 1,
      challenge: {title: {en: 'Balloon pals', es: 'Con globos'}, description: {en: 'Pose!', es: '¡Posa!'}, artworkKey: 'balloon'},
      currentPhotoVersionId: 'version', galleryAvailable: true, processingStatus: 'ready', isScoringEligible: true}]})
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  render(<App />)
  fireEvent.click(await screen.findByRole('link', {name: /Balloon pals.*Complete/}))
  const thumb = await screen.findByRole('button', {name: 'Enlarge photo'})
  await waitFor(() => expect(thumb.querySelector('img')?.getAttribute('src')).toBe('/image/small'))
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(screen.getByRole('button', {name: 'Ampliar foto'}))
  const large = await screen.findByRole('img', {name: 'Con globos'})
  expect(large.getAttribute('src')).toBe('/image/large-1')
  fireEvent.error(large)
  await waitFor(() => expect(screen.getByRole('img', {name: 'Con globos'}).getAttribute('src')).toBe('/image/large-2'))
  fireEvent.click(screen.getByRole('button', {name: 'Cerrar foto'}))
  expect(document.activeElement).toBe(thumb)
})
