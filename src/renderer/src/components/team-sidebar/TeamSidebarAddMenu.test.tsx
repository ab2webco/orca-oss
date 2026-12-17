// @vitest-environment happy-dom
// ORCA-1783, D8: with the project's lead on a paired host, the Team header + offered Start the lead,
// because the body passed only this host's lead. It now offers that lead instead.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamProjectLead } from './team-project-lead'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

const STATE = {
  repos: [{ id: 'repo-1' }],
  activeGroupIdByWorktree: {},
  openTaskPage: vi.fn(),
  openModal: vi.fn()
}
vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof STATE) => unknown) => select(STATE)
}))
vi.mock('./team-sidebar-store', () => ({
  useTeamSidebarStore: (select: (s: { selection: null }) => unknown) => select({ selection: null })
}))
const startTeam = vi.fn()
vi.mock('@/components/team-panel/use-start-team', () => ({ useStartTeam: () => startTeam }))
vi.mock('./team-start-lead', () => ({
  TeamStartLeadMenuItem: ({ onStart }: { onStart: ((id: string | null) => void) | null }) => (
    <button type="button" onClick={() => onStart?.(null)}>
      Start the lead
    </button>
  )
}))
const selectTeamSidebarLead = vi.fn()
vi.mock('./TeamSidebarLeads', () => ({
  selectTeamSidebarLead: (row: unknown) => selectTeamSidebarLead(row)
}))
const refreshTeamSidebarLeads = vi.fn()
vi.mock('./use-team-sidebar-leads', () => ({
  refreshTeamSidebarLeads: () => refreshTeamSidebarLeads()
}))

import { TeamSidebarAddMenu } from './TeamSidebarAddMenu'
import { TooltipProvider } from '@/components/ui/tooltip'

const LEAD: TeamSidebarLeadRow = {
  key: 'runtime:env-mini:term_1',
  hostId: 'runtime:env-mini',
  handle: 'term_1',
  paneKey: 'tab-mini:1',
  worktreeId: 'wt-mini',
  label: 'Mochi',
  projectName: 'orca-oss',
  hostLabel: 'mac-mini',
  since: null,
  unproven: false,
  current: true,
  team: null
}

function openMenu(projectLead: TeamProjectLead, leadWorktreeId: string | null = null): void {
  render(
    <TooltipProvider>
      <TeamSidebarAddMenu leadWorktreeId={leadWorktreeId} projectLead={projectLead} />
    </TooltipProvider>
  )
  fireEvent.pointerDown(screen.getByRole('button', { name: 'New' }), {
    button: 0,
    pointerType: 'mouse'
  })
}

beforeEach(() => {
  startTeam.mockClear()
  selectTeamSidebarLead.mockClear()
  refreshTeamSidebarLeads.mockClear()
})
afterEach(cleanup)

describe('Team header + with the project lead on another host', () => {
  it('offers that lead, never a second Start', () => {
    openMenu({ kind: 'lead', lead: LEAD })
    expect(screen.queryByText('Start the lead')).toBeNull()
    expect(screen.getByText('Mochi on mac-mini')).toBeTruthy()
    fireEvent.click(screen.getByText('Go to the lead'))
    expect(selectTeamSidebarLead).toHaveBeenCalledWith(LEAD)
    expect(startTeam).not.toHaveBeenCalled()
  })

  it('reads every host again as it opens', () => {
    openMenu({ kind: 'none' })
    expect(refreshTeamSidebarLeads).toHaveBeenCalledTimes(1)
  })

  // Why (ORCA-1783 C1): a host that did not answer is unknown, not a lead, so Start stays.
  it('a host that did not answer keeps Start and offers a check beside it', () => {
    openMenu({ kind: 'unread', hosts: ['mac-mini'] })
    expect(screen.getByText('mac-mini did not answer')).toBeTruthy()
    refreshTeamSidebarLeads.mockClear()
    fireEvent.click(screen.getByText('Check the hosts again'))
    expect(refreshTeamSidebarLeads).toHaveBeenCalledTimes(1)
    cleanup()
    openMenu({ kind: 'unread', hosts: ['mac-mini'] })
    fireEvent.click(screen.getByRole('button', { name: 'Start the lead' }))
    expect(startTeam).toHaveBeenCalledWith('lead', null)
  })

  it('shows Start disabled while a host has not answered yet', () => {
    openMenu({ kind: 'checking' })
    expect(screen.queryByRole('button', { name: 'Start the lead' })).toBeNull()
    expect(screen.getByText('Checking the other hosts…')).toBeTruthy()
  })

  it('control: with no lead anywhere, Start the lead runs', () => {
    openMenu({ kind: 'none' })
    fireEvent.click(screen.getByText('Start the lead'))
    expect(startTeam).toHaveBeenCalledWith('lead', null)
  })

  it('control: a lead on this host keeps the Team group and hides Start', () => {
    openMenu({ kind: 'lead', lead: { ...LEAD, hostLabel: null } }, 'wt-1')
    expect(screen.getByText('New workspace')).toBeTruthy()
    expect(screen.queryByText('Start the lead')).toBeNull()
    expect(screen.queryByText('Go to the lead')).toBeNull()
  })
})
