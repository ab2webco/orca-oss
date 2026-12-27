// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarAgentSelection } from './team-sidebar-agent-view'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'

const CLARA = { kind: 'member' as const, paneKey: 'tab-clara:1', worktreeId: 'w-clara' }
const HUGO = {
  kind: 'member' as const,
  paneKey: 'tab-hugo:1',
  worktreeId: 'w-hugo',
  executionHostId: 'runtime:m1' as const
}
const retry = vi.fn()
let source: unknown = { section: { kind: 'loading' }, retry: null }
let agent: TeamSidebarAgentSelection = CLARA
let knownWorktrees: string[] = []
let statuses = new Map<string, unknown>()
const getKnownWorktreeById = vi.fn((worktreeId: string, _hostId?: string) =>
  knownWorktrees.includes(worktreeId) ? { id: worktreeId, repoId: 'r-reservas' } : undefined
)

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) =>
    select({ getKnownWorktreeById, agentStatusByPaneKey: statuses, repos: [] })
}))
vi.mock('./use-team-sidebar-agent', () => ({ useTeamSidebarAgent: () => agent }))
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelModel: () => source
}))

/** The open project's team as the panel reads it: its lead alone, so another team's member is not in it. */
const OPEN_TEAM = {
  section: {
    kind: 'ready',
    value: {
      kind: 'team',
      lead: { paneKey: 'tab-reservas:1', worktreeId: 'w-reservas' },
      members: []
    }
  },
  retry: null
}

function liveMember(paneKey: string, displayName: string): unknown {
  return {
    paneKey,
    state: 'working',
    prompt: '',
    updatedAt: 1,
    stateStartedAt: 1,
    stateHistory: [],
    orchestration: { parentPaneKey: 'tab-pagos:1', displayName }
  }
}

beforeEach(() => {
  source = OPEN_TEAM
  knownWorktrees = ['w-reservas']
  statuses = new Map()
  getKnownWorktreeById.mockClear()
})

describe("a selected agent's card while its team is read", () => {
  it('says the team cannot be read, with its retry, instead of reading it forever', () => {
    source = { section: { kind: 'error', message: 'The host did not answer.' }, retry }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'error', agent: CLARA, retry })
  })

  it('reads as loading while the read is on its way', () => {
    source = { section: { kind: 'loading', team: true }, retry: null }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })
})

describe("another team's live member whose workspace this window does not hold", () => {
  it('says where a local member works, never that it left its team', () => {
    agent = CLARA
    statuses.set(CLARA.paneKey, liveMember(CLARA.paneKey, 'Clara · PAY-1'))
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({
      state: 'elsewhere',
      agent: CLARA,
      name: 'Clara',
      hostId: 'local'
    })
  })

  it("says where a paired host's member works, on that host", () => {
    agent = HUGO
    statuses.set(HUGO.paneKey, liveMember(HUGO.paneKey, 'Hugo · PAY-2'))
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({
      state: 'elsewhere',
      agent: HUGO,
      name: 'Hugo',
      hostId: 'runtime:m1'
    })
    expect(getKnownWorktreeById).toHaveBeenCalledWith('w-hugo', 'runtime:m1')
  })

  it('still reads gone for a member that really left, whose status row is gone with it', () => {
    agent = CLARA
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'gone', agent: CLARA })
  })

  it('still reads gone for a member missing from a team whose workspace this window holds', () => {
    agent = CLARA
    knownWorktrees = ['w-reservas', 'w-clara']
    statuses.set(CLARA.paneKey, liveMember(CLARA.paneKey, 'Clara · PAY-1'))
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'gone', agent: CLARA })
  })
})
