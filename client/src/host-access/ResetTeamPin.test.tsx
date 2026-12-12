// @vitest-environment jsdom
import '../dialog.fixture'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, test, vi} from 'vitest'
import {App} from '../App'

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

for (const phase of ['before_start', 'playing', 'ended']) test.each([
  ['en', 'Reset team PIN', 'New 4-digit PIN', 'Save PIN', 'Saving…', 'Check your connection', 'PIN updated', 'Close'],
  ['es', 'Restablecer PIN del equipo', 'Nuevo PIN de 4 dígitos', 'Guardar PIN', 'Guardando…', 'Revisa tu conexión', 'PIN actualizado', 'Cerrar'],
])(`host can retry a guest team PIN reset during ${phase} in %s`,
  async (language, reset, label, save, pending, offline, saved, close) => {
    history.replaceState(null, '', '/?game=party#view=host')
    localStorage.setItem('bingo.language', language)
    const scope = {sessionId: 'phone', hostSessionId: 'host'}
    const team = {id: 'host-team', displayName: 'Family', isHostTeam: true}
    const teams = [{...team, hasPin: false, competes: false},
      {id: 'guest', displayName: 'Cousins', isHostTeam: false, hasPin: true, competes: true}]
    const requests: unknown[] = []
    let finish!: (reply: Response) => void
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/session')) return Response.json({
        sessionId: scope.sessionId, game: {id: 'party', phase}, team, boardId: null,
        hostAccess: {hostSessionId: scope.hostSessionId, expiresAt: new Date(Date.now() + 60_000).toISOString()},
      })
      if (url.endsWith('/readiness')) return Response.json({...scope, phase, teams, hostTeamCompetes: false,
        competitorCount: 1, challengeCount: 16, targetSize: 16, requiredCount: 1, blockers: []})
      if (url.endsWith('/dashboard')) {
        const counts = {accepted: 0, late: 0, processing: 0, outstanding: 0, failed: 0}
        return Response.json({...scope, phase, counts, standings: [], teams: teams.map(({id, displayName, competes}) =>
          ({id, displayName, competes, joined: true, counts, attention: []}))})
      }
      requests.push([url, init.method, JSON.parse(String(init.body))])
      if (requests.length === 1) return new Promise<Response>(resolve => { finish = resolve })
      if (requests.length === 2) return Response.json(scope)
      return Response.json({code: 'host_access_required', requestId: 'expired'}, {status: 403})
    })
    render(<App />)
    const trigger = await screen.findByRole('button', {name: reset + ' · Cousins'})
    expect(screen.queryByRole('button', {name: reset + ' · Family'})).toBeNull()
    fireEvent.click(trigger)
    const dialog = within(screen.getByRole('dialog', {name: reset + ' · Cousins'}))
    const field = dialog.getByLabelText<HTMLInputElement>(label)
    const submit = dialog.getByRole('button', {name: save})
    expect(field.type).toBe('password')
    expect(field.value).toBe('')
    fireEvent.change(field, {target: {value: '123'}})
    expect(submit.hasAttribute('disabled')).toBe(true)
    fireEvent.change(field, {target: {value: '0123'}})
    fireEvent.click(submit)
    dialog.getByText(pending)
    expect(field.disabled).toBe(true)
    finish(Response.json({code: 'unavailable', requestId: 'retry'}, {status: 503}))
    expect((await dialog.findByRole('alert')).textContent).toContain(offline)
    expect(field.value).toBe('0123')
    fireEvent.click(submit)
    await dialog.findByText(saved)
    expect(dialog.queryByLabelText(label)).toBeNull()
    const request = ['/api/games/party/host/teams/guest/reset-pin', 'POST', {pin: '0123'}]
    expect(requests).toEqual([request, request])
    fireEvent.click(dialog.getByRole('button', {name: close}))
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(trigger)
    const fresh = screen.getByLabelText<HTMLInputElement>(label)
    expect(fresh.value).toBe('')
    fireEvent.change(fresh, {target: {value: '0091'}})
    fireEvent.click(screen.getByRole('button', {name: save}))
    await screen.findByRole('link', {name: language === 'en' ? 'Host controls' : 'Anfitrión'})
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('button', {name: reset + ' · Cousins'})).toBeNull()
  })
