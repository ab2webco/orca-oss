// @vitest-environment happy-dom

import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import type { TeamLeadRoster } from '@/components/team-panel/team-panel-lead-read'
import type { GameLeadTeamCount } from '../../../../shared/orchestrator-game-lead-teams'

const PAIRED = 'runtime:314f0257'
const SSH = 'ssh:ssh-1781150020961-ayneut'

let state: Record<string, unknown> = {}
const rosters = new Map<string, TeamLeadRoster>()
const readTeamLeadRoster = vi.fn(async (target: RuntimeClientTarget) => {
  const key = target.kind === 'local' ? 'local' : target.environmentId
  return rosters.get(key) ?? { leads: [], restoring: [] }
})

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select(state)
}))
vi.mock('@/components/team-panel/team-panel-lead-read', () => ({
  readTeamLeadRoster: (target: RuntimeClientTarget) => readTeamLeadRoster(target)
}))
const teamsByHost = new Map<string, GameLeadTeamCount[] | null>()
const readTeamLeadTeams = vi.fn(
  async (target: RuntimeClientTarget) =>
    teamsByHost.get(target.kind === 'local' ? 'local' : target.environmentId) ?? null
)
vi.mock('./team-sidebar-lead-teams-read', () => ({
  readTeamLeadTeams: (target: RuntimeClientTarget) => readTeamLeadTeams(target)
}))
vi.mock('./team-sidebar-host-label', () => ({
  useTeamSidebarHostLabel: () => (hostId: string) =>
    hostId === SSH ? 'mbpM1' : hostId === PAIRED ? 'm1' : 'Local Mac'
}))

const lead = (handle: string, worktreeId: string) => ({
  handle,
  project: 'orca-oss',
  label: 'Alfred',
  since: '2026-12-14T22:00:00.000Z',
  paneKey: `tab-${handle}:leaf`,
  worktreeId
})

async function rowsFor(repos: { id: string; executionHostId?: string; connectionId?: string }[]) {
  state = {
    repos: repos.map((repo) => ({ displayName: repo.id, ...repo })),
    worktreesByRepo: { 'orca-oss': [{ id: 'wt-lead' }] },
    activeWorktreeId: 'wt-lead'
  }
  vi.resetModules()
  const { useTeamSidebarLeads } = await import('./use-team-sidebar-leads')
  const view = renderHook(() => useTeamSidebarLeads())
  await waitFor(() => expect(readTeamLeadRoster).toHaveBeenCalled())
  // Why settle every read: a duplicate row lands only when the last host's read resolves.
  await act(async () => {
    await Promise.all(readTeamLeadRoster.mock.results.map((one) => one.value))
    await Promise.all(readTeamLeadTeams.mock.results.map((one) => one.value))
  })
  return view.result.current
}

beforeEach(() => {
  readTeamLeadRoster.mockClear()
  readTeamLeadTeams.mockClear()
  teamsByHost.clear()
  rosters.clear()
  rosters.set('local', { leads: [lead('term_mac', 'wt-lead')], restoring: [] })
})

describe('useTeamSidebarLeads', () => {
  // Why (ORCA-1746): an SSH host's leads live in this computer's registry; reading it per SSH host
  // listed the Mac's one lead a second time under the SSH host's name.
  it("lists this computer's lead once beside an SSH host", async () => {
    const rows = await rowsFor([
      { id: 'orca-oss' },
      { id: 'lune-core', connectionId: 'ssh-1781150020961-ayneut' }
    ])

    expect(rows.map((row) => [row.handle, row.hostLabel])).toEqual([['term_mac', null]])
    expect(readTeamLeadRoster.mock.calls.map(([target]) => target)).toEqual([{ kind: 'local' }])
  })

  it('lists one lead beside a paired host that runs none', async () => {
    const rows = await rowsFor([{ id: 'orca-oss' }, { id: 'remote', executionHostId: PAIRED }])

    expect(rows.map((row) => [row.handle, row.hostLabel])).toEqual([['term_mac', null]])
  })

  it('still lists a real lead on a paired host, labelled with that host', async () => {
    rosters.set('314f0257', { leads: [lead('term_m1', 'wt-remote')], restoring: [] })

    const rows = await rowsFor([{ id: 'orca-oss' }, { id: 'remote', executionHostId: PAIRED }])

    expect(rows.map((row) => [row.handle, row.hostLabel]).sort()).toEqual([
      ['term_m1', 'm1'],
      ['term_mac', null]
    ])
  })

  // Why (ORCA-1757): the Projects rows and Working now count other leads' members from their host.
  it("carries each lead's member counts from its host, and none from an older host", async () => {
    rosters.set('314f0257', { leads: [lead('term_m1', 'wt-remote')], restoring: [] })
    teamsByHost.set('local', [
      { handle: 'term_mac', paneKey: 'tab-term_mac:leaf', members: 3, working: 2, waiting: 1 }
    ])

    const rows = await rowsFor([{ id: 'orca-oss' }, { id: 'remote', executionHostId: PAIRED }])

    expect(
      rows
        .map((row) => [row.handle, row.team])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    ).toEqual([
      ['term_m1', null],
      ['term_mac', { members: 3, working: 2, waiting: 1 }]
    ])
  })
})
