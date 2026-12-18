// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { NewTabTeamMenuState } from './new-tab-team-menu-state'
import type { TeamProjectLead } from '@/components/team-sidebar/team-project-lead'
import type * as TeamProjectLeadModule from '@/components/team-sidebar/team-project-lead'
import type { TeamSidebarLeadRow } from '@/components/team-sidebar/team-sidebar-leads'
import { NewTabMenuSections } from './NewTabMenuSections'

let teamState: NewTabTeamMenuState = { kind: 'no-team' }
let projectLead: TeamProjectLead = { kind: 'none' }
const hiddenAgentsSeen: unknown[] = []

vi.mock('@/components/team-sidebar/team-project-lead', async (importOriginal) => ({
  ...(await importOriginal<typeof TeamProjectLeadModule>()),
  useWorktreeProject: () => null,
  useTeamProjectLead: () => projectLead
}))
vi.mock('@/components/team-sidebar/team-project-lead-items', () => ({
  TeamProjectLeadItems: () => <div role="menuitem">Go to the project lead</div>
}))
vi.mock('@/components/team-sidebar/use-team-sidebar-leads', () => ({
  refreshTeamSidebarLeads: vi.fn()
}))

vi.mock('./use-new-tab-agent-accounts', () => ({
  useNewTabAgentAccounts: () => ({
    local: true,
    providers: { claude: null, codex: null },
    labelOf: () => 'Account'
  })
}))
vi.mock('./use-new-tab-team-menu', () => ({
  useNewTabTeamMenu: () => ({
    state: teamState,
    projectName: 'orca-oss',
    target: { kind: 'local' }
  })
}))
vi.mock('./use-new-tab-team-actions', () => ({
  useNewTabTeamActions: () => ({
    onGoToLead: vi.fn(),
    onAddMember: vi.fn(),
    onReopen: vi.fn(),
    onStartFresh: vi.fn()
  })
}))
vi.mock('./QuickLaunchButton', () => ({
  QuickLaunchAgentMenuItems: (props: { hiddenAgents?: unknown }) => {
    hiddenAgentsSeen.push(props.hiddenAgents)
    return <div role="menuitem">Claude</div>
  }
}))

const LIVE: NewTabTeamMenuState = {
  kind: 'lead-live',
  leadName: 'Alfred',
  lead: { paneKey: 'p', terminalHandle: 't', worktreeId: 'w', host: { kind: 'local' } },
  todo: [],
  memberAgent: 'claude'
}

function renderSections(): void {
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>+</DropdownMenuTrigger>
      <DropdownMenuContent>
        <NewTabMenuSections worktreeId="wt-1" groupId="g-1" onFocusTerminal={vi.fn()}>
          <DropdownMenuItem>New terminal</DropdownMenuItem>
        </NewTabMenuSections>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Why from the document: the menu's parts in the order it draws them.
const order = (): string[] =>
  screen
    .getAllByRole('menuitem')
    .map((one) => one.textContent ?? '')
    .filter((text) => ['New terminal', 'Go to lead · Alfred', 'Claude'].includes(text))

beforeEach(() => {
  teamState = { kind: 'no-team' }
  projectLead = { kind: 'none' }
  hiddenAgentsSeen.length = 0
})
afterEach(cleanup)

// Why (ORCA-1701): upstream 1.4.304's order below the search, with no second team (ORCA-717).
describe('NewTabMenuSections', () => {
  it('draws the icon row, then the agents, with no Terminal or Agents heading', () => {
    renderSections()

    expect(order()).toEqual(['New terminal', 'Claude'])
    expect(screen.queryByText('Terminal')).toBeNull()
    expect(screen.queryByText('Agents')).toBeNull()
    expect(hiddenAgentsSeen.at(-1)).toEqual([])
  })

  it('puts the Team group between the icon row and the agents, without Claude Agent Teams', () => {
    teamState = LIVE
    renderSections()

    expect(order()).toEqual(['New terminal', 'Go to lead · Alfred', 'Claude'])
    expect(screen.getByText('Team')).toBeTruthy()
    expect(hiddenAgentsSeen.at(-1)).toEqual(['claude-agent-teams'])
  })

  // Why (ORCA-1783): the one list has no Team + menu, so this menu alone must refuse a second lead.
  it("offers the project's lead on another host and no second team beside it", () => {
    projectLead = {
      kind: 'lead',
      lead: {
        key: 'ssh:mini:lead',
        hostId: 'ssh:mini',
        hostLabel: 'mac-mini'
      } as TeamSidebarLeadRow
    }
    renderSections()

    expect(screen.getByText('Go to the project lead')).toBeTruthy()
    expect(hiddenAgentsSeen.at(-1)).toEqual(['claude-agent-teams'])
  })

  it('keeps the team launcher while a host that did not answer leaves the lead unknown', () => {
    projectLead = { kind: 'unread', hosts: ['mac-mini'] }
    renderSections()

    expect(hiddenAgentsSeen.at(-1)).toEqual([])
  })

  it('offers no team rows and no second team while the lead restores', () => {
    teamState = { kind: 'pending' }
    renderSections()

    expect(order()).toEqual(['New terminal', 'Claude'])
    expect(screen.queryByText('Team')).toBeNull()
    expect(hiddenAgentsSeen.at(-1)).toEqual(['claude-agent-teams'])
  })
})
