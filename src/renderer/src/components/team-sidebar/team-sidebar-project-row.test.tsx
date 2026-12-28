// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'

const openModal = vi.fn()
vi.mock('@/store', () => ({
  useAppStore: Object.assign((select: (s: unknown) => unknown) => select({}), {
    getState: () => ({ openModal })
  })
}))
vi.mock('./team-sidebar-agent-tabs', () => ({ TeamSidebarAgentTabs: () => null }))

const { TeamSidebarProjectRowView } = await import('./team-sidebar-project-row')

function rowOf(localRepoId: string | null): TeamSidebarProjectRow {
  return {
    key: 'miku-bot',
    repoId: 'r-imac',
    repoIds: ['r-imac'],
    localRepoId,
    name: 'miku-bot',
    workspaceCount: 0,
    latestWorktreeId: null,
    hosts: [{ hostId: 'runtime:env-imac', label: 'imac', count: 0 }],
    worktrees: [],
    lastActivityAt: 0,
    working: 0,
    needsYou: 0,
    hasLead: false,
    leads: [],
    unseen: { working: 0, waiting: 0 }
  }
}

function renderRow(row: TeamSidebarProjectRow) {
  return render(
    <TeamSidebarProjectRowView
      row={row}
      live={{ byWorktree: new Map(), membersByLeadPane: new Map(), offlineMembers: new Set() }}
      current={false}
      expanded={false}
      pinned={false}
      now={0}
      onSelect={vi.fn()}
      onToggle={vi.fn()}
      onPin={vi.fn()}
    />
  )
}

afterEach(() => {
  cleanup()
  openModal.mockReset()
})

describe('TeamSidebarProjectRowView', () => {
  it('offers to add a project this computer does not hold, through Add Project', () => {
    const { container } = renderRow(rowOf(null))

    const add = container.querySelector('[data-team-sidebar-project-add-here]')
    expect(add).not.toBeNull()
    fireEvent.click(add as Element)
    expect(openModal).toHaveBeenCalledWith('add-repo')
  })

  it('offers nothing to add when this computer holds the project', () => {
    const { container } = renderRow(rowOf('r-mac'))

    expect(container.querySelector('[data-team-sidebar-project-add-here]')).toBeNull()
  })
})
