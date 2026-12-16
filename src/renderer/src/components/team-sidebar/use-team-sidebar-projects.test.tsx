// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { useTeamSidebarProjectRows } from './use-team-sidebar-projects'

const LEAF = '00000000-0000-4000-8000-000000000001'
const now = Date.now()

const state = {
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
      { paneKey: `tab-k:${LEAF}`, state: 'working', updatedAt: now, stateStartedAt: now }
    ],
    [
      `tab-x:${LEAF}`,
      {
        paneKey: `tab-x:${LEAF}`,
        state: 'blocked',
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
  useTeamSidebarHostLabel: () => (hostId: string) => (hostId === 'local' ? 'This Mac' : 'm1')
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
})
