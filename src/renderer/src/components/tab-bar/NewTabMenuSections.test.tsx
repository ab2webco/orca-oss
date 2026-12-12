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
import { NewTabMenuSections } from './NewTabMenuSections'

let teamState: NewTabTeamMenuState = { kind: 'no-team' }
const hiddenAgentsSeen: unknown[] = []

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

  it('offers no team rows and no second team while the lead restores', () => {
    teamState = { kind: 'pending' }
    renderSections()

    expect(order()).toEqual(['New terminal', 'Claude'])
    expect(screen.queryByText('Team')).toBeNull()
    expect(hiddenAgentsSeen.at(-1)).toEqual(['claude-agent-teams'])
  })
})
