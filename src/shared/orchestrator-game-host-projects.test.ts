import { describe, expect, it } from 'vitest'

import { otherProjectMembersOf, withOtherProjectMembers } from './orchestrator-game-host-projects'
import type { OrchestratorGameState } from './orchestrator-game-state'
import type { RuntimeWorktreeAgentRow, RuntimeWorktreePsSummary } from './runtime-types'

const row = (paneKey: string, extra: Partial<RuntimeWorktreeAgentRow> = {}) =>
  ({
    paneKey,
    parentPaneKey: null,
    state: 'working',
    agentType: 'claude',
    prompt: '',
    taskTitle: null,
    displayName: null,
    lastAssistantMessage: null,
    toolName: null,
    toolInput: null,
    interrupted: false,
    stateStartedAt: 0,
    updatedAt: 0,
    ...extra
  }) as RuntimeWorktreeAgentRow

const worktree = (
  worktreeId: string,
  repo: string,
  agents: RuntimeWorktreeAgentRow[],
  terminals = { liveTerminalCount: 1, hasAttachedPty: true }
) => ({ worktreeId, repo, agents, ...terminals }) as unknown as RuntimeWorktreePsSummary

const NO_TERMINAL = { liveTerminalCount: 0, hasAttachedPty: false }

describe('otherProjectMembersOf (ORCA-1284)', () => {
  const ownFleet = { paneKeys: new Set(['own-1']), worktrees: new Set(['local\0wt-own-2']) }

  it('counts each other project’s dispatched members per host, never this lead’s own', () => {
    expect(
      otherProjectMembersOf(
        [
          {
            host: 'local',
            worktrees: [
              worktree('wt-own-1', 'orca-oss', [row('own-1', { dispatched: true })]),
              worktree('wt-own-2', 'orca-oss', [row('own-2', { dispatched: true })]),
              worktree('wt-c1', 'cineco', [row('c1', { dispatched: true })]),
              worktree('wt-c2', 'cineco', [row('c2', { dispatched: true, state: 'done' })]),
              worktree('wt-k1', 'koombea', [row('k1', { dispatched: true })])
            ]
          },
          {
            host: 'm1',
            worktrees: [worktree('wt-c3', 'cineco', [row('c3', { dispatched: true })])]
          }
        ],
        ownFleet
      )
    ).toEqual([
      { host: 'local', repo: 'cineco', running: 2 },
      { host: 'local', repo: 'koombea', running: 1 },
      { host: 'm1', repo: 'cineco', running: 1 }
    ])
  })

  it('leaves out sessions no lead launched, hydrated history, and an older host’s rows', () => {
    expect(
      otherProjectMembersOf(
        [
          {
            host: 'local',
            worktrees: [
              worktree('wt-a', 'cineco', [
                row('typed-by-hand'),
                row('restored', { dispatched: true, restoredUnconfirmed: true })
              ])
            ]
          },
          // Why: a host older than ORCA-1284 publishes no `dispatched`, so its rows read as unlaunched.
          { host: 'old', worktrees: [worktree('wt-b', 'cineco', [row('b1')])] }
        ],
        ownFleet
      )
    ).toEqual([])
  })
})

describe('otherProjectMembersOf counts a slot only while a terminal runs there (ORCA-1501)', () => {
  const ownFleet = { paneKeys: new Set<string>(), worktrees: new Set<string>() }
  const done = (paneKey: string) => row(paneKey, { dispatched: true, state: 'done' })

  it('never counts a dispatched row whose worktree has no live terminal, local or remote, git or folder', () => {
    expect(
      otherProjectMembersOf(
        [
          {
            host: 'local',
            worktrees: [
              // Why: cin-1889 kept a `done` row from 39 h before, with its tab saved and no PTY.
              worktree('wt-cin-1889', 'cineco', [done('c1')], NO_TERMINAL),
              worktree('folder-ws', 'notes', [row('f1', { dispatched: true })], NO_TERMINAL)
            ]
          },
          // Why: netsa-403 kept a 6-day-old `done` row while contabo ran nothing of helpdesk.
          {
            host: 'orca-contabo',
            worktrees: [worktree('wt-netsa-403', 'helpdesk', [done('h1')], NO_TERMINAL)]
          }
        ],
        ownFleet
      )
    ).toEqual([])
  })

  it('still counts a member idle at its prompt, and a terminal known only by its attached PTY', () => {
    expect(
      otherProjectMembersOf(
        [
          {
            host: 'local',
            worktrees: [
              worktree('wt-idle', 'cineco', [done('c1')]),
              worktree('wt-pty', 'cineco', [row('c2', { dispatched: true })], {
                liveTerminalCount: 0,
                hasAttachedPty: true
              })
            ]
          }
        ],
        ownFleet
      )
    ).toEqual([{ host: 'local', repo: 'cineco', running: 2 }])
  })
})

describe('withOtherProjectMembers (ORCA-1284)', () => {
  const lead = {
    role: 'lead',
    agents: [
      { paneKey: 'lead-pane', isLeader: true },
      { paneKey: 'remote:ctx-1', remote: { host: 'm1' }, worktree: { id: 'wt-m1-own' } }
    ]
  } as unknown as OrchestratorGameState
  const hosts = [
    {
      host: 'local',
      worktrees: [
        worktree('wt-lead', 'orca-oss', [row('sub', { dispatched: true })]),
        worktree('wt-c', 'cineco', [row('c', { dispatched: true })])
      ]
    },
    {
      host: 'm1',
      worktrees: [
        worktree('wt-m1-own', 'orca-oss', [row('m1-own', { dispatched: true })]),
        worktree('wt-m1-k', 'koombea', [row('k', { dispatched: true })])
      ]
    }
  ]

  it('leaves out the lead’s checkout and its members on paired hosts', () => {
    expect(withOtherProjectMembers(lead, hosts, 'wt-lead').otherProjectMembers).toEqual([
      { host: 'local', repo: 'cineco', running: 1 },
      { host: 'm1', repo: 'koombea', running: 1 }
    ])
  })

  it('adds the members other projects’ leads in this Orca placed on paired hosts, never its own (ORCA-1284)', () => {
    const launched = [
      { host: 'm1', repo: 'orca-oss', dispatchId: 'ctx-1' },
      { host: 'm1', repo: 'koombea', dispatchId: 'ctx-2' },
      { host: 'm1', repo: 'cineco', dispatchId: 'ctx-3' }
    ]
    expect(withOtherProjectMembers(lead, hosts, 'wt-lead', launched).otherProjectMembers).toEqual([
      { host: 'local', repo: 'cineco', running: 1 },
      { host: 'm1', repo: 'koombea', running: 2 },
      { host: 'm1', repo: 'cineco', running: 1 }
    ])
  })

  it('leaves a member’s state, and a lead with no other project around, as they were', () => {
    const member = { ...lead, role: 'member' } as OrchestratorGameState
    expect(withOtherProjectMembers(member, hosts, 'wt-lead')).toBe(member)
    expect(
      withOtherProjectMembers(
        lead,
        hosts.slice(0, 1).map((one) => ({ ...one, worktrees: one.worktrees.slice(0, 1) })),
        'wt-lead'
      )
    ).toBe(lead)
  })
})
