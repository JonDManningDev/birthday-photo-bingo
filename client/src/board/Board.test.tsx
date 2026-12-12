// @vitest-environment jsdom
import {emptyScore} from './score.fixture'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import { App } from '../App'

beforeEach(() => { history.replaceState(null, '', '/?game=party') })

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

test('open a bilingual challenge, retain it on an unchanged read, and return focus to its tile', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let conditional = 0
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/session')) return Response.json(session)
    if (new Headers(options.headers).get('If-None-Match') === '"first"') {
      conditional++
      return new Response(null, {status: 304})
    }
    return Response.json({...session, score: emptyScore, phase: 'playing', spaces: [
      {id: 'one', bingoLineKeys: [], position: 1, challenge: {title: {en: 'Balloon pals', es: 'Con globos'},
        description: {en: 'Pose with a guest and a balloon.', es: 'Posa con alguien y un globo.'}, artworkKey: 'balloon'}},
      {id: 'two', bingoLineKeys: [], position: 2, challenge: null},
    ]}, {headers: {ETag: '"first"'}})
  })
  render(<App />)
  const tile = await screen.findByRole('link', {name: /Balloon pals.*Incomplete/})
  fireEvent.click(tile)
  await screen.findByText('Pose with a guest and a balloon.')
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(conditional).toBe(1))
  expect(screen.getByText('Pose with a guest and a balloon.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  await waitFor(() => expect(document.activeElement).toBe(tile))
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  fireEvent.click(tile)
  await screen.findByText('Posa con alguien y un globo.')
  expect(screen.queryByRole('link', {name: 'Volver'})).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: 'Cerrar'}))
  await waitFor(() => expect(document.activeElement).toBe(tile))
  fireEvent.click(screen.getByRole('link', {name: /Casilla libre.*Completa/}))
  expect(screen.queryByRole('link', {name: 'Subir'})).toBeNull()
  expect(screen.getByText('Esta casilla empieza completa.')).toBeTruthy()
})

test('saved bingos show intersecting lines and points in either language without a celebration', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  const spaces = Array.from({length: 16}, (_, i) => ({
    id: String(i + 1), position: i + 1, challenge: null,
    bingoLineKeys: ['row_' + (Math.floor(i / 4) + 1), 'column_' + (i % 4 + 1),
      ...([0, 5, 10, 15].includes(i) ? ['diagonal_down'] : []), ...([3, 6, 9, 12].includes(i) ? ['diagonal_up'] : [])],
  }))
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(session)
    : Response.json({...session, phase: 'playing', spaces, openingScore: {bingoCount: 10, bonusPoints: 10},
      score: {bingoCount: 10, bonusPoints: 10, totalPoints: 20,
      lineKeys: ['row_1', 'row_2', 'row_3', 'row_4', 'column_1', 'column_2', 'column_3', 'column_4', 'diagonal_down', 'diagonal_up']}}))
  render(<App />)
  await screen.findByText('10 bingos')
  expect(screen.getByText('20 points')).toBeTruthy()
  expect(screen.getByText('Free spaces gave us 10 bingos and 10 bonus points at the start.')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  const tile = screen.getByRole('link', {name: /Free space.*row 2, column 3, rising diagonal/})
  fireEvent.click(screen.getByRole('button', {name: 'Español'}))
  expect(screen.getByText('20 puntos')).toBeTruthy()
  expect(screen.getByText('Las casillas libres nos dieron 10 bingos y 10 puntos extra al empezar.')).toBeTruthy()
  fireEvent.click(screen.getByRole('link', {name: /Casilla libre.*fila 2, columna 3, diagonal ascendente/}))
  await screen.findByText('Esta casilla empieza completa.')
  fireEvent.click(screen.getByRole('button', {name: 'Cerrar'}))
  await waitFor(() => expect(document.activeElement).toBe(tile))
})

test('a guest can retry a failed board read and rejoin when the session expires', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  let reads = 0
  let expired = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/session')) return expired
      ? Response.json({code: 'session_expired'}, {status: 401}) : Response.json(session)
    if (url.endsWith('/teams')) return Response.json({
      teams: [{...session.team, isHostTeam: false}], phase: 'playing', canCreateTeam: false, canClaimHost: false,
    })
    if (++reads === 1) return Response.json({code: 'unavailable'}, {status: 503})
    return Response.json({...session, score: emptyScore, phase: 'before_start', spaces: [
      {id: 'two', bingoLineKeys: [], position: 2, challenge: null},
    ]})
  })
  render(<App />)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', {name: 'Try again'}))
  await screen.findByText('Before Start')
  expired = true
  fireEvent(window, new Event('online'))
  await screen.findByText('Your session has ended. Join your team again.')
  expect(screen.queryByRole('link', {name: /Free space/})).toBeNull()
})

test('a direct picker link follows browser Back and Forward and closes to its focused tile', async () => {
  const session = {game: {id: 'party', phase: 'playing'}, sessionId: 'device', boardId: 'board', team: {id: 'team', displayName: 'Party Guests'}}
  history.replaceState(null, '', '/?game=party#space=one&view=upload')
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/session') ? Response.json(session)
    : Response.json({...session, score: emptyScore, phase: 'playing', spaces: [{id: 'one', bingoLineKeys: [], challenge: {
      title: {en: 'En cámara', es: 'En cámara'}, description: {en: 'Smile', es: 'Sonríe'}, artworkKey: 'camera',
    }}]}))
  render(<App />)
  const heading = await screen.findByRole('heading', {name: 'En cámara'})
  expect(document.activeElement).toBe(heading)
  expect(heading.classList.contains('accented-label')).toBe(true)
  expect(screen.getByRole('link', {name: 'Go back'}).getAttribute('href')).toBe('#space=one')
  history.back()
  await screen.findByText('Smile')
  history.forward()
  await screen.findByLabelText('Choose from library')
  fireEvent.click(screen.getByRole('link', {name: 'Board'}))
  const tile = await screen.findByRole('link', {name: /En cámara.*Incomplete/})
  expect(tile.getAttribute('href')).toBe('#space=one')
  expect(location.search).toBe('?game=party')
  await waitFor(() => expect(document.activeElement).toBe(tile))
  history.forward()
  await screen.findByText('Smile')
})
