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
const rosterErrors = new Map<string, Error>()
const readTeamLeadRoster = vi.fn(async (target: RuntimeClientTarget) => {
  const key = target.kind === 'local' ? 'local' : target.environmentId
  const error = rosterErrors.get(key)
  if (error) {
    throw error
  }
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

type RepoSpec = { id: string; executionHostId?: string; connectionId?: string }

async function settleReads(): Promise<void> {
  await waitFor(() => expect(readTeamLeadRoster).toHaveBeenCalled())
  // Why settle every read: a duplicate row lands only when the last host's read resolves.
  await act(async () => {
    await Promise.allSettled(readTeamLeadRoster.mock.results.map((one) => one.value))
    await Promise.allSettled(readTeamLeadTeams.mock.results.map((one) => one.value))
  })
}

async function rowsFor(repos: RepoSpec[]) {
  state = {
    repos: repos.map((repo) => ({ displayName: repo.id, ...repo })),
    worktreesByRepo: { 'orca-oss': [{ id: 'wt-lead' }] },
    activeWorktreeId: 'wt-lead'
  }
  vi.resetModules()
  const { useTeamSidebarLeads } = await import('./use-team-sidebar-leads')
  const view = renderHook(() => useTeamSidebarLeads())
  await settleReads()
  return view.result.current
}

/** The C1 path: each host's read state, as the one-lead-per-project rule sees it. */
async function projectLeadFor(repos: RepoSpec[]) {
  state = {
    repos: repos.map((repo) => ({ displayName: repo.id, ...repo })),
    worktreesByRepo: {},
    activeWorktreeId: null
  }
  vi.resetModules()
  const { useTeamSidebarLeads, useTeamLeadReads } = await import('./use-team-sidebar-leads')
  const { teamProjectLeadOf } = await import('./team-project-lead')
  const view = renderHook(() => ({ rows: useTeamSidebarLeads(), reads: useTeamLeadReads() }))
  await settleReads()
  const { rows, reads } = view.result.current
  return teamProjectLeadOf({
    rows,
    project: { name: 'cineco', repoId: 'cineco', leadHostId: 'local' },
    reads: reads.map((read) => ({
      hostLabel: read.hostId === PAIRED ? 'm1' : 'Local Mac',
      state: read.state
    }))
  })
}

beforeEach(() => {
  readTeamLeadRoster.mockClear()
  readTeamLeadTeams.mockClear()
  teamsByHost.clear()
  rosters.clear()
  rosterErrors.clear()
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

  // Why (ORCA-1783 C1): a host that did not answer is unknown, so Start stays and names it.
  it('names a paired host whose leads read failed, so a lead start can say it could not see there', async () => {
    rosterErrors.set('314f0257', new Error('connect ETIMEDOUT'))

    const projectLead = await projectLeadFor([
      { id: 'cineco' },
      { id: 'remote', executionHostId: PAIRED }
    ])

    expect(projectLead).toEqual({ kind: 'unread', hosts: ['m1'] })
  })

  // Why (ORCA-1783): right after a restart the host lists no lead yet, only the one it restores.
  it('keeps a host restoring its lead after a restart as checking, not as running no lead', async () => {
    rosters.set('local', { leads: [], restoring: ['tab-lead:leaf'] })

    const projectLead = await projectLeadFor([{ id: 'cineco' }])

    expect(projectLead).toEqual({ kind: 'checking' })
  })

  it('reads a host older than game.leads as running no lead, not as unread', async () => {
    rosterErrors.set(
      '314f0257',
      Object.assign(new Error('Unknown method game.leads'), { code: 'method_not_found' })
    )

    const projectLead = await projectLeadFor([
      { id: 'cineco' },
      { id: 'remote', executionHostId: PAIRED }
    ])

    expect(projectLead).toEqual({ kind: 'none' })
  })
})
