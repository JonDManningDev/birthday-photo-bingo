// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

test('open a bilingual challenge, retain it on an unchanged read, and return focus to its tile', async () => {
  const session = {sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let conditional = 0
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (new Headers(options.headers).get('If-None-Match') === '"first"') {
      conditional++
      return new Response(null, {status: 304})
    }
    return Response.json({...session, phase: 'playing', spaces: [
      {id: 'one', position: 1, challenge: {title: {en: 'Balloon pals', es: 'Con globos'},
        description: {en: 'Pose with a guest and a balloon.', es: 'Posa con alguien y un globo.'}, artworkKey: 'balloon'}},
      {id: 'two', position: 2, challenge: null},
    ]}, {headers: {ETag: '"first"'}})
  })
  render(<App />)
  const tile = await screen.findByRole('button', {name: /Balloon pals.*Incomplete/})
  fireEvent.click(tile)
  await screen.findByText('Pose with a guest and a balloon.')
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(conditional).toBe(1))
  expect(screen.getByText('Pose with a guest and a balloon.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  expect(document.activeElement).toBe(tile)
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(tile)
  await screen.findByText('Posa con alguien y un globo.')
  fireEvent.click(screen.getByRole('button', {name: 'Volver'}))
  expect(document.activeElement).toBe(tile)
  fireEvent.click(screen.getByRole('button', {name: /Casilla libre.*Completa/}))
  expect(screen.queryByRole('button', {name: 'Subir'})).toBeNull()
  expect(screen.getByText('Esta casilla empieza completa.')).toBeTruthy()
})

test('a guest can retry a failed board read and rejoin when the session expires', async () => {
  const session = {sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let reads = 0
  let expired = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return expired
      ? Response.json({code: 'session_expired'}, {status: 401}) : Response.json(session)
    if (url.endsWith('/teams')) return Response.json({teams: [{...session.team, alreadyJoined: true}]})
    if (++reads === 1) return Response.json({code: 'unavailable'}, {status: 503})
    return Response.json({...session, phase: 'before_start', spaces: [
      {id: 'two', position: 2, challenge: null},
    ]})
  })
  render(<App />)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', {name: 'Try again'}))
  await screen.findByText('Before Start')
  expired = true
  fireEvent(window, new Event('online'))
  await screen.findByText('Your session has ended. Join your team again.')
  expect(screen.queryByRole('button', {name: /Free space/})).toBeNull()
})
