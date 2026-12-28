import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamSidebarLeadMemberLines,
  teamSidebarLiveOf,
  teamSidebarProjectLive
} from './team-sidebar-live'
import { teamSidebarLeadTeamShown } from './team-sidebar-teams'

const NOW = 1_000_000

// Why a fixed clock: a row silent past 30 minutes counts idle, measured against now.
beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
})
afterEach(() => {
  vi.useRealTimers()
})
const LEAF = ['1', '2', '3', '4', '5'].map((n) => `00000000-0000-4000-8000-00000000000${n}`)

function entry(paneKey: string, over: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    state: 'working',
    prompt: '',
    updatedAt: NOW - 1_000,
    stateStartedAt: NOW - 5_000,
    paneKey,
    stateHistory: [],
    ...over
  } as AgentStatusEntry
}

describe('teamSidebarLiveOf', () => {
  it('counts working and waiting agents per worktree as their rows read, from tabs or the row itself', () => {
    const live = teamSidebarLiveOf(
      [
        entry(`tab-a:${LEAF[0]}`),
        entry(`tab-a:${LEAF[1]}`, { state: 'blocked' }),
        // Why: an SSH host's replayed agent carries its worktree before any tab here.
        entry(`tab-ssh:${LEAF[0]}`, { worktreeId: 'w-ssh' }),
        entry(`tab-a:${LEAF[2]}`, { state: 'done' }),
        // Why not counted: its row reads idle once silent past 30 minutes, so Working now does too (ORCA-1783).
        entry(`tab-a:${LEAF[3]}`, { updatedAt: NOW - 31 * 60 * 1000 }),
        entry(`tab-a:${LEAF[4]}`, { state: 'blocked', updatedAt: NOW - 31 * 60 * 1000 })
      ],
      { 'w-a': [{ id: 'tab-a' }] },
      new Set(),
      NOW
    )

    expect(Object.fromEntries(live.byWorktree)).toEqual({
      'w-a': { working: 1, waiting: 1 },
      'w-ssh': { working: 1, waiting: 0 }
    })
  })

  it("counts members by their lead's pane as the host writes it", () => {
    const live = teamSidebarLiveOf(
      [
        entry(`tab-m:${LEAF[0]}`, {
          worktreeId: 'w-m',
          orchestration: { taskId: 't', dispatchId: 'd', parentPaneKey: 'lead-tab:leaf-1' }
        })
      ],
      {}
    )

    expect(live.membersByLeadPane.get('lead-tab:leaf-1')).toEqual({
      members: 1,
      working: 1,
      waiting: 0
    })
  })

  // Why: after a reboot a plain agent restored at a prompt kept a needs-you on its project, its process gone.
  it('counts no plain agent restored from disk until a live hook confirms it, as its worktree card does', () => {
    const live = teamSidebarLiveOf(
      [
        entry(`tab-a:${LEAF[0]}`, { state: 'waiting', restoredUnconfirmed: true }),
        entry(`tab-a:${LEAF[1]}`, { state: 'working', restoredUnconfirmed: true }),
        entry(`tab-a:${LEAF[2]}`, { state: 'waiting' })
      ],
      { 'w-a': [{ id: 'tab-a' }] }
    )

    expect(Object.fromEntries(live.byWorktree)).toEqual({ 'w-a': { working: 0, waiting: 1 } })
  })
})

describe('teamSidebarProjectLive', () => {
  const live = {
    byWorktree: new Map([
      ['w-1', { working: 2, waiting: 1 }],
      ['w-other', { working: 5, waiting: 0 }]
    ]),
    membersByLeadPane: new Map([['lead:1', { members: 1, working: 1, waiting: 0 }]]),
    offlineMembers: new Set<string>()
  }

  it("adds the members a lead's host counts that no row here shows", () => {
    const count = teamSidebarProjectLive(
      ['w-1'],
      [{ paneKey: 'lead:1', team: { members: 4, working: 3, waiting: 1 }, offline: false }],
      live
    )

    expect(count).toEqual({ working: 4, waiting: 2, unseen: { working: 2, waiting: 1 } })
  })

  it('counts only rows when the host is older than game.leadTeams', () => {
    const count = teamSidebarProjectLive(
      ['w-1'],
      [{ paneKey: 'lead:1', team: null, offline: false }],
      live
    )

    expect(count).toEqual({ working: 2, waiting: 1, unseen: { working: 0, waiting: 0 } })
  })

  // Why: a paired host went offline with 3 working members; its row said Offline while Working now kept 3.
  it.each([
    ['its last read', { members: 3, working: 3, waiting: 1 }],
    ['no read yet', null]
  ])("counts none of an offline host's lead's members from %s", (_case, team) => {
    const restored = {
      ...live,
      membersByLeadPane: new Map([['lead:2', { members: 0, working: 0, waiting: 0, restored: 1 }]])
    }
    const count = teamSidebarProjectLive([], [{ paneKey: 'lead:2', team, offline: true }], restored)

    expect(count).toEqual({ working: 0, waiting: 0, unseen: { working: 0, waiting: 0 } })
  })

  it('never subtracts when this window sees more members than the host counted', () => {
    const count = teamSidebarProjectLive(
      [],
      [{ paneKey: 'lead:1', team: { members: 0, working: 0, waiting: 0 }, offline: false }],
      live
    )

    expect(count.unseen).toEqual({ working: 0, waiting: 0 })
  })
})

// ORCA-1783: Working now read "3 trabajando" over a lead and members whose rows added up to 6.
describe("Working now counts exactly the agents its project's rows show working", () => {
  const lead = `tab-l:${LEAF[0]}`
  const tabs = {
    'w-l': [{ id: 'tab-l' }, { id: 'tab-p' }],
    'w-m1': [{ id: 'tab-m1' }],
    'w-m2': [{ id: 'tab-m2' }]
  }
  const member = (tab: string, over: Partial<AgentStatusEntry> = {}) =>
    entry(`${tab}:${LEAF[1]}`, {
      orchestration: { taskId: tab, dispatchId: tab, parentPaneKey: lead },
      toolName: 'Bash',
      ...over
    } as Partial<AgentStatusEntry>)
  const entries = [
    entry(lead),
    // Why quiet: a long command sends no hook event for over 30 min, yet its row reads working.
    member('tab-m1', { updatedAt: NOW - 31 * 60 * 1000 }),
    member('tab-m2'),
    entry(`tab-p:${LEAF[2]}`)
  ]

  it('the lead, each member as its row reads, and plain agents, before its host count arrives', () => {
    const cards = teamSidebarLeadMemberLines(entries, tabs, lead).map(
      (line) => JSON.parse(line) as TeamMemberCard
    )
    const badge = teamSidebarLeadTeamShown(null, cards)?.working ?? 0
    const live = teamSidebarLiveOf(entries, tabs)
    const count = teamSidebarProjectLive(
      ['w-l', 'w-m1', 'w-m2'],
      [{ paneKey: lead, team: null, offline: false }],
      live
    )

    expect(badge).toBe(2)
    // The lead and the plain agent in w-l, beside the badge's two members.
    expect(count.working).toBe(1 + 1 + badge)
  })

  // Why: a paired host's lead went offline; its two members read unreachable, yet its project said 2 working.
  it("counts none of an offline host's lead's members, in its project or any worktree", () => {
    const offline = new Set([lead])
    const live = teamSidebarLiveOf(entries, tabs, offline)
    const count = teamSidebarProjectLive(
      ['w-l', 'w-m1', 'w-m2'],
      [{ paneKey: lead, team: { members: 2, working: 2, waiting: 0 }, offline: true }],
      live
    )

    // The lead's own pane and the plain agent stay: only the members read unreachable.
    expect(count.working).toBe(2)
    expect(live.byWorktree.has('w-m1')).toBe(false)
    expect(live.byWorktree.has('w-m2')).toBe(false)
    expect(live.membersByLeadPane.has(lead)).toBe(false)
    expect([...live.offlineMembers].sort()).toEqual([`tab-m1:${LEAF[1]}`, `tab-m2:${LEAF[1]}`])
  })
})

// ORCA-1783: another project's team opens to the members its lead launched, as this window sees them.
describe('teamSidebarLeadMemberLines', () => {
  it("lists the agents whose parent is the lead's pane, by worktree, never the lead or others", () => {
    const lead = `tab-l:${LEAF[0]}`
    const child = (paneKey: string, parent: string, over: Partial<AgentStatusEntry> = {}) =>
      entry(paneKey, {
        orchestration: { parentPaneKey: parent },
        ...over
      } as Partial<AgentStatusEntry>)
    const panes = teamSidebarLeadMemberLines(
      [
        entry(lead),
        child(`tab-b:${LEAF[1]}`, lead),
        child(`tab-c:${LEAF[2]}`, lead, { state: 'done' }),
        child(`tab-x:${LEAF[3]}`, `tab-other:${LEAF[0]}`)
      ],
      { 'w-b': [{ id: 'tab-b' }], 'w-c': [{ id: 'tab-c' }], 'w-x': [{ id: 'tab-x' }] },
      lead
    )

    expect(
      panes.map((line) => JSON.parse(line) as { worktreeId: string; condition: string })
    ).toEqual([
      expect.objectContaining({ worktreeId: 'w-b', condition: 'working' }),
      expect.objectContaining({ worktreeId: 'w-c', condition: 'done' })
    ])
  })
})

// ORCA-1783 (G1): a restored prompt whose PTY is gone read idle in its row yet still needed the person
// in the project row and another lead's row, as this window cannot tell gone from alive.
describe('a restored waiting member, which only its host can confirm', () => {
  const lead = `tab-l:${LEAF[0]}`
  const tabs = { 'w-m': [{ id: 'tab-m' }] }
  const entries = [
    entry(`tab-m:${LEAF[1]}`, {
      state: 'waiting',
      restoredUnconfirmed: true,
      toolName: 'Bash',
      orchestration: { taskId: 't', dispatchId: 'd', parentPaneKey: lead }
    } as Partial<AgentStatusEntry>)
  ]
  const readAll = (team: { members: number; working: number; waiting: number } | null) => {
    const cards = teamSidebarLeadMemberLines(entries, tabs, lead).map(
      (line) => JSON.parse(line) as TeamMemberCard
    )
    const project = teamSidebarProjectLive(
      ['w-m'],
      [{ paneKey: lead, team, offline: false }],
      teamSidebarLiveOf(entries, tabs)
    )
    return {
      row: cards[0].needsYou,
      project: project.waiting,
      lead: teamSidebarLeadTeamShown(team, cards)?.waiting ?? 0,
      working: project.working
    }
  }

  it('counts 0 everywhere once its host knows its PTY is gone', () => {
    expect(readAll({ members: 1, working: 0, waiting: 0 })).toMatchObject({
      project: 0,
      lead: 0,
      working: 0
    })
  })

  it.each([
    ['its host counts it waiting, alive or unknown', { members: 1, working: 0, waiting: 1 }],
    ['its host has not answered yet', null]
  ])('counts 1 everywhere, as its row reads it, while %s', (_case, team) => {
    expect(readAll(team)).toEqual({ row: true, project: 1, lead: 1, working: 0 })
  })
})
