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
let layouts: Record<string, unknown> = {}
const getKnownWorktreeById = vi.fn((worktreeId: string, _hostId?: string) =>
  knownWorktrees.includes(worktreeId) ? { id: worktreeId, repoId: 'r-reservas' } : undefined
)

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) =>
    select({
      getKnownWorktreeById,
      agentStatusByPaneKey: statuses,
      terminalLayoutsByTabId: layouts,
      repos: []
    })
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
  layouts = {}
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

// ORCA-1783: two leads of one project; the team read here is the first one's.
describe('a selected lead that is not the lead of the team read here', () => {
  const SECOND = {
    kind: 'lead' as const,
    paneKey: 'tab-reservas-m1:1',
    worktreeId: 'w-reservas-m1',
    executionHostId: 'runtime:m1' as const,
    name: 'Bruno'
  }

  it("says where it works, on its host, never showing the other lead's card", () => {
    agent = SECOND
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({
      state: 'elsewhere',
      agent: SECOND,
      name: 'Bruno',
      hostId: 'runtime:m1'
    })
    expect(getKnownWorktreeById).toHaveBeenCalledWith('w-reservas-m1', 'runtime:m1')
  })

  it('reads as loading while its own workspace, held here, has its team read', () => {
    agent = SECOND
    knownWorktrees = ['w-reservas', 'w-reservas-m1']
    layouts = { 'tab-reservas-m1': { root: { type: 'leaf', leafId: '1' } } }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })

  it("still shows the read team's own lead its card", () => {
    agent = { kind: 'lead', paneKey: 'tab-reservas:1', worktreeId: 'w-reservas' }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toMatchObject({ state: 'ready', card: { role: 'lead' } })
  })

  it('shows the read lead its card when a lead start picked it by worktree before the read', () => {
    agent = { kind: 'lead', paneKey: '', worktreeId: 'w-reservas' }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toMatchObject({
      state: 'ready',
      card: { role: 'lead', lead: { paneKey: 'tab-reservas:1' } }
    })
  })

  it("never gives a lead picked by another worktree the read lead's card", () => {
    agent = { kind: 'lead', paneKey: '', worktreeId: 'w-reservas-m1' }
    knownWorktrees = ['w-reservas', 'w-reservas-m1']
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })

  it('reads gone once its pane has ended, never reading the team forever', () => {
    agent = SECOND
    knownWorktrees = ['w-reservas', 'w-reservas-m1']
    layouts = { 'tab-reservas-m1': { root: { type: 'leaf', leafId: '2' } } }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'gone', agent: SECOND })
  })

  it('reads gone when the read is no team and its pane has no status left', () => {
    agent = { kind: 'lead', paneKey: 'tab-reservas:1', worktreeId: 'w-reservas' }
    source = { section: { kind: 'ready', value: { kind: 'none' } }, retry: null }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toMatchObject({ state: 'gone' })
  })
})

// ORCA-1833: a lead's row keeps its host's pane key, while this window keys a paired host's pane
// `web-terminal-<hostTab>:<leaf>`; with another lead's team read here, the card waits for its own.
describe("a held lead's card while the other lead's team is read here", () => {
  const LEAF = '7d9f2a52-3c1e-4b8a-9f6d-2e4c8b1a0f35'
  const OTHER_LEAF = '0b5e8c1d-6a2f-4e7b-8c3d-9f1a2b4c6d8e'
  const leaf = (leafId: string): unknown => ({ root: { type: 'leaf', leafId } })
  const MIRRORED_TAB = 'web-terminal-tab-reservas-m1'
  const leadOn = (
    tabId: string,
    executionHostId?: TeamSidebarAgentSelection['executionHostId']
  ): TeamSidebarAgentSelection => ({
    kind: 'lead',
    paneKey: `${tabId}:${LEAF}`,
    worktreeId: 'w-reservas-m1',
    ...(executionHostId ? { executionHostId } : {}),
    name: 'Bruno'
  })

  beforeEach(() => {
    knownWorktrees = ['w-reservas', 'w-reservas-m1']
  })

  it("reads as loading, never gone, while a paired host's lead runs in its mirrored pane", () => {
    agent = leadOn('tab-reservas-m1', 'runtime:m1')
    layouts = { [MIRRORED_TAB]: leaf(LEAF) }
    statuses.set(`${MIRRORED_TAB}:${LEAF}`, liveMember(`${MIRRORED_TAB}:${LEAF}`, 'Bruno'))
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })

  it("reads as loading while a paired lead's mirrored status arrived before its layout", () => {
    agent = leadOn('tab-reservas-m1', 'runtime:m1')
    statuses.set(`${MIRRORED_TAB}:${LEAF}`, liveMember(`${MIRRORED_TAB}:${LEAF}`, 'Bruno'))
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })

  it("still reads gone once a paired host's lead pane has ended", () => {
    agent = leadOn('tab-reservas-m1', 'runtime:m1')
    layouts = { [MIRRORED_TAB]: leaf(OTHER_LEAF) }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'gone', agent })
  })

  it('reads a local lead as before: loading while its pane runs, gone once it ended', () => {
    agent = leadOn('tab-reservas-m1')
    layouts = { 'tab-reservas-m1': leaf(LEAF) }
    expect(renderHook(() => useTeamSidebarAgentCard()).result.current).toEqual({
      state: 'loading'
    })
    layouts = { 'tab-reservas-m1': leaf(OTHER_LEAF) }
    expect(renderHook(() => useTeamSidebarAgentCard()).result.current).toEqual({
      state: 'gone',
      agent
    })
  })

  it('reads an SSH lead as before: loading while its pane runs, gone once it ended', () => {
    agent = leadOn('tab-reservas-m1', 'ssh:box')
    layouts = { 'tab-reservas-m1': leaf(LEAF) }
    expect(renderHook(() => useTeamSidebarAgentCard()).result.current).toEqual({
      state: 'loading'
    })
    layouts = { 'tab-reservas-m1': leaf(OTHER_LEAF) }
    expect(renderHook(() => useTeamSidebarAgentCard()).result.current).toEqual({
      state: 'gone',
      agent
    })
  })
})
