import {hostRead, hostWrite, type HostScope} from '../host-access/api'
import type {Phase, Team} from '../team-access/api'

export interface Readiness {
  phase: Phase
  hostTeamCompetes: boolean
  teams: (Team & {isHostTeam: boolean, hasPin: boolean, competes: boolean})[]
  competitorCount: number
  challengeCount: number
  requiredCount: number
  targetSize: number
  blockers: ('missing_pin' | 'empty_pool' | 'too_many_required' | 'existing_boards')[]
}

export const readReadiness = hostRead<Readiness>('readiness')

export const removeGuestTeam = (scope: HostScope, teamId: string, signal: AbortSignal) =>
  hostWrite(scope, 'teams/' + encodeURIComponent(teamId), {
    method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({hostSessionId: scope.hostSessionId}), signal,
  })

export const confirmStart = (scope: HostScope, hostTeamCompetes: boolean, signal: AbortSignal) =>
  hostWrite(scope, 'start', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({hostTeamCompetes}), signal,
  })

export const saveParticipation = (scope: HostScope, hostTeamCompetes: boolean, signal: AbortSignal) =>
  hostWrite<Readiness>(scope, 'participation', {
    method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({hostTeamCompetes}), signal,
  })
