// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { useTeamSidebarProjectRows } from './use-team-sidebar-projects'

const LEAF = '00000000-0000-4000-8000-000000000001'
const now = Date.now()

const KOOMBEA_ID = '46247b2e-331c-42a8-af2c-af8d81688974'

const state: Record<string, unknown> = {
  runtimeEnvironments: [{ id: 'm1', name: 'm1' }],
  runtimeEnvironmentCatalogHydrated: true,
  repos: [
    { id: 'r-mac', displayName: 'orca-oss', path: '/a' },
    { id: 'r-m1', displayName: 'orca-oss', path: '/b', executionHostId: 'runtime:m1' },
    { id: 'r-k', displayName: 'koombea-ci', path: '/c' }
  ],
  worktreesByRepo: {
    'r-mac': [{ id: 'w-mac', lastActivityAt: now - 1_000 }],
    'r-m1': [{ id: 'w-m1', lastActivityAt: now - 5_000 }],
    'r-k': [{ id: 'w-k', lastActivityAt: now - 60_000 }]
  },
  tabsByWorktree: { 'w-k': [{ id: 'tab-k' }] },
  agentStatusByPaneKey: new Map([
    [
      `tab-k:${LEAF}`,
      {
        paneKey: `tab-k:${LEAF}`,
        state: 'working',
        prompt: '',
        updatedAt: now,
        stateStartedAt: now
      }
    ],
    [
      `tab-x:${LEAF}`,
      {
        paneKey: `tab-x:${LEAF}`,
        state: 'blocked',
        prompt: '',
        worktreeId: 'w-k',
        updatedAt: now,
        stateStartedAt: now
      }
    ]
  ])
}

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select(state)
}))
vi.mock('./team-sidebar-host-label', () => ({
  useTeamSidebarHostLabel: () => (hostId: string) =>
    ({ local: 'This Mac', [`runtime:${KOOMBEA_ID}`]: 'koombea', 'runtime:env-imac': 'imac' })[
      hostId
    ] ?? hostId.replace('runtime:', '')
}))

const lead = {
  key: 'runtime:m1:term_l',
  paneKey: 'lead:1',
  projectName: 'orca-oss',
  team: { members: 3, working: 2, waiting: 1 }
} as TeamSidebarLeadRow

describe('useTeamSidebarProjectRows', () => {
  it("joins each project's hosts, live agents, questions and leads' counts", () => {
    useGameInboxAppState.setState({
      hosts: [
        {
          environmentId: null,
          status: 'ok',
          projects: [
            {
              repoId: 'r-k',
              repoName: 'koombea-ci',
              worktreeId: 'w-k',
              questions: [{ id: 'q1' } as never, { id: 'q2' } as never]
            }
          ]
        }
      ]
    })

    const { result } = renderHook(() => useTeamSidebarProjectRows([lead]))

    const byName = Object.fromEntries(result.current.rows.map((row) => [row.name, row]))
    expect(byName['koombea-ci']).toMatchObject({
      working: 1,
      // One agent waiting, known only by its worktree, and two open questions.
      needsYou: 3,
      hasLead: false
    })
    expect(byName['orca-oss']).toMatchObject({
      working: 2,
      needsYou: 1,
      hasLead: true,
      unseen: { working: 2, waiting: 1 },
      hosts: [
        { hostId: 'local', label: 'This Mac', count: 1 },
        { hostId: 'runtime:m1', label: 'm1', count: 1 }
      ]
    })
    expect(result.current.live.byWorktree.get('w-k')).toEqual({ working: 1, waiting: 1 })
  })

  it('names each computer once: a host stamped by name joins its environment, an unknown one reads not linked', () => {
    useGameInboxAppState.setState({ hosts: [] })
    Object.assign(state, {
      runtimeEnvironments: [
        { id: KOOMBEA_ID, name: 'koombea' },
        { id: 'env-imac', name: 'imac' }
      ],
      repos: [
        { id: 'r-name', displayName: 'miku-bot', path: '/a', executionHostId: 'runtime:koombea' },
        {
          id: 'r-id',
          displayName: 'miku-bot',
          path: '/a',
          executionHostId: `runtime:${KOOMBEA_ID}`
        },
        { id: 'r-imac', displayName: 'miku-bot', path: '/b', executionHostId: 'runtime:env-imac' },
        { id: 'r-gone', displayName: 'miku-bot', path: '/c', executionHostId: 'runtime:old-box' },
        { id: 'r-mac', displayName: 'miku-bot', path: '/d' }
      ],
      worktreesByRepo: {
        'r-name': [
          { id: 'w-1', lastActivityAt: now - 1_000 },
          { id: 'w-2', lastActivityAt: now - 2_000 }
        ],
        'r-id': [{ id: 'w-3', lastActivityAt: now - 3_000 }],
        'r-imac': [{ id: 'w-4', lastActivityAt: now - 4_000 }]
      }
    })

    const { result } = renderHook(() => useTeamSidebarProjectRows([]))

    expect(result.current.rows).toHaveLength(1)
    expect(result.current.rows[0].hosts).toEqual([
      { hostId: 'local', label: 'This Mac', count: 0 },
      { hostId: `runtime:${KOOMBEA_ID}`, label: 'koombea', count: 3 },
      { hostId: 'runtime:env-imac', label: 'imac', count: 1 },
      { hostId: 'runtime:old-box', label: 'old-box (not linked)', count: 0 }
    ])
  })

  it("reads this computer's copy of a project its host no longer lists as not linked, never the host's own", () => {
    const host = `runtime:${KOOMBEA_ID}`
    Object.assign(state, {
      runtimeEnvironments: [{ id: KOOMBEA_ID, name: 'koombea' }],
      pairedHostUnlinkedRepoIds: { [host]: ['r-ghost', 'r-ghost-2'] },
      repos: [
        { id: 'r-ghost', displayName: 'miku-bot', path: '/a', executionHostId: host },
        { id: 'r-ghost-2', displayName: 'orca-oss', path: '/b', executionHostId: host },
        { id: 'r-listed', displayName: 'orca-oss', path: '/b', executionHostId: host }
      ],
      worktreesByRepo: { 'r-listed': [{ id: 'w-1', lastActivityAt: now }] }
    })

    const { result } = renderHook(() => useTeamSidebarProjectRows([]))

    const hostsOf = (name: string) => result.current.rows.find((row) => row.name === name)?.hosts
    expect(hostsOf('miku-bot')).toEqual([{ hostId: host, label: 'koombea (not linked)', count: 0 }])
    expect(hostsOf('orca-oss')).toEqual([{ hostId: host, label: 'koombea', count: 1 }])
  })
})
