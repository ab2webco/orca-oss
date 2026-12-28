// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { TeamSidebarLeadMembers } from './team-sidebar-lead-members'
import { useTeamSidebarStore } from './team-sidebar-store'
import { teamSidebarAgentOf } from './team-sidebar-agent-view'

const CLARA = 'tab-clara:00000000-0000-4000-8000-000000000001'
const TOMAS = 'tab-tomas:00000000-0000-4000-8000-000000000002'

const state = {
  activeWorktreeId: 'w-tomas' as string | null,
  activeWorkspaceExecutionHostId: null,
  tabsByWorktree: {},
  getKnownWorktreeById: (id: string) => ({ id, repoId: id === 'w-clara' ? 'r-pagos' : 'r-res' }),
  setRightSidebarTab: vi.fn(),
  setRightSidebarOpen: vi.fn()
}
const activate = vi.fn((worktreeId: string, _options: unknown) => {
  state.activeWorktreeId = worktreeId
  return {}
})

vi.mock('@/store', () => {
  const useAppStore = (select: (s: unknown) => unknown) => select(state)
  useAppStore.getState = () => state
  return { useAppStore }
})
vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: (worktreeId: string, options: unknown) => activate(worktreeId, options)
}))
vi.mock('@/lib/activate-tab-and-focus-pane', () => ({ activateTabAndFocusPane: vi.fn() }))
vi.mock('@/components/team-panel/use-team-panel-look', () => ({
  useTeamPanelLook: () => 'classic'
}))
vi.mock('@/components/sidebar/SidebarTeamAgentRow', () => ({
  SidebarTeamAgentRow: ({ row }: { row: { card: TeamMemberCard } }) => <span>{row.card.name}</span>
}))

const lead = (hostId: string): TeamSidebarLeadRow => ({
  key: `${hostId}:term_pagos`,
  hostId,
  handle: 'term_pagos',
  paneKey: 'tab-pagos:00000000-0000-4000-8000-000000000009',
  worktreeId: 'w-pagos',
  label: 'Rhea',
  projectName: 'api-pagos-demo',
  hostLabel: null,
  since: null,
  unproven: false,
  current: false,
  team: null,
  offline: false
})

const clara = { paneKey: CLARA, worktreeId: 'w-clara', name: 'Clara' } as TeamMemberCard

beforeEach(() => {
  state.activeWorktreeId = 'w-tomas'
  activate.mockClear()
  state.setRightSidebarTab.mockClear()
  // Tomás, of the open project, was the row selected before.
  useTeamSidebarStore.getState().select({ kind: 'member', paneKey: TOMAS, worktreeId: 'w-tomas' })
  useTeamSidebarStore.getState().anchor('w-tomas')
})
afterEach(cleanup)

describe("another project's member row", () => {
  it('takes the selection from the row before and opens its Home in its own workspace', () => {
    const view = render(<TeamSidebarLeadMembers lead={lead('local')} cards={[clara]} now={0} />)
    fireEvent.click(view.getByText('Clara'))

    const { selection, anchorWorktreeId } = useTeamSidebarStore.getState()
    expect(selection).toEqual({ kind: 'member', paneKey: CLARA, worktreeId: 'w-clara' })
    expect(activate).toHaveBeenCalledWith('w-clara', { revealInSidebar: false })
    // The right sidebar is about her while her workspace stays open: her Home, not Files.
    expect(teamSidebarAgentOf(selection, anchorWorktreeId, state.activeWorktreeId)).toEqual(
      selection
    )
    expect(state.setRightSidebarTab).toHaveBeenLastCalledWith('agent')
  })

  it("keeps a paired host's member on its host", () => {
    const view = render(
      <TeamSidebarLeadMembers lead={lead('runtime:m1')} cards={[clara]} now={0} />
    )
    fireEvent.click(view.getByText('Clara'))

    expect(useTeamSidebarStore.getState().selection).toEqual({
      kind: 'member',
      paneKey: CLARA,
      worktreeId: 'w-clara',
      executionHostId: 'runtime:m1'
    })
    expect(activate).toHaveBeenCalledWith('w-clara', {
      revealInSidebar: false,
      executionHostId: 'runtime:m1'
    })
  })
})
