import { describe, expect, it } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import {
  teamSidebarLeadMemberLines,
  teamSidebarLiveOf,
  teamSidebarProjectLive
} from './team-sidebar-live'

const NOW = 1_000_000
const LEAF = ['1', '2', '3', '4'].map((n) => `00000000-0000-4000-8000-00000000000${n}`)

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
  it('counts working and waiting agents per worktree, from tabs or the row itself', () => {
    const live = teamSidebarLiveOf(
      [
        entry(`tab-a:${LEAF[0]}`),
        entry(`tab-a:${LEAF[1]}`, { state: 'blocked' }),
        // Why: an SSH host's replayed agent carries its worktree before any tab here.
        entry(`tab-ssh:${LEAF[0]}`, { worktreeId: 'w-ssh' }),
        entry(`tab-a:${LEAF[2]}`, { state: 'done' }),
        entry(`tab-a:${LEAF[3]}`, { updatedAt: NOW - 31 * 60 * 1000 })
      ],
      { 'w-a': [{ id: 'tab-a' }] },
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
      {},
      NOW
    )

    expect(live.membersByLeadPane.get('lead-tab:leaf-1')).toEqual({ working: 1, waiting: 0 })
  })
})

describe('teamSidebarProjectLive', () => {
  const live = {
    byWorktree: new Map([
      ['w-1', { working: 2, waiting: 1 }],
      ['w-other', { working: 5, waiting: 0 }]
    ]),
    membersByLeadPane: new Map([['lead:1', { working: 1, waiting: 0 }]])
  }

  it("adds the members a lead's host counts that no row here shows", () => {
    const count = teamSidebarProjectLive(
      ['w-1'],
      [{ paneKey: 'lead:1', team: { members: 4, working: 3, waiting: 1 } }],
      live
    )

    expect(count).toEqual({ working: 4, waiting: 2, unseen: { working: 2, waiting: 1 } })
  })

  it('counts only rows when the host is older than game.leadTeams', () => {
    const count = teamSidebarProjectLive(['w-1'], [{ paneKey: 'lead:1', team: null }], live)

    expect(count).toEqual({ working: 2, waiting: 1, unseen: { working: 0, waiting: 0 } })
  })

  it('never subtracts when this window sees more members than the host counted', () => {
    const count = teamSidebarProjectLive(
      [],
      [{ paneKey: 'lead:1', team: { members: 0, working: 0, waiting: 0 } }],
      live
    )

    expect(count.unseen).toEqual({ working: 0, waiting: 0 })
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
