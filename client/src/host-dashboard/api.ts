import type {LeaderboardResponse} from '../leaderboard/api'
import {hostRead, hostWrite, type HostScope} from '../host-access/api'
import type {Team} from '../team-access/api'
import type {Language} from '../team-access/language'

type Counts = {accepted: number, outstanding: number, processing: number, failed: number, late: number}

export interface Dashboard extends LeaderboardResponse {
  counts: Counts
  teams: (Team & {
    joined: boolean, competes: boolean, counts: Counts,
    attention: {challenge: Record<Language, string>, status: 'outstanding' | 'processing' | 'failed' | 'thumbnail_failed'}[],
  })[]
}

export const readDashboard = hostRead<Dashboard>('dashboard')

export const confirmEnd = (scope: HostScope, signal: AbortSignal) =>
  hostWrite(scope, 'end', {method: 'POST', signal})
