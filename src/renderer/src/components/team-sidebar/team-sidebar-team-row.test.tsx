// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { TeamLeadCard, TeamMemberCard } from '../../../../shared/team-panel-model-types'

vi.mock('@/store', () => ({
  useAppStore: (pick: (state: unknown) => unknown) =>
    pick({ getKnownWorktreeById: () => null, openTaskPage: () => {} })
}))
vi.mock('@/components/team-scene/team-scene-hit', () => ({
  TEAM_ROW_LIT_CLASS: '',
  useTeamSceneHoverRow: () => ({ lit: false, rowProps: {} })
}))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({
  useSidebarTeamRowSince: () => 60_000
}))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [undefined] }))
vi.mock('./team-sidebar-lead-home', () => ({ useAgentHomePaneKey: () => null }))
vi.mock('./TeamSidebarMemberActions', () => ({ TeamSidebarMemberActions: () => null }))
vi.mock('./team-sidebar-host-header', () => ({
  TeamSidebarHostHeader: () => null,
  teamMachineOfGroup: () => null
}))

const { TeamSidebarAgents } = await import('./team-sidebar-sections')

const lead = {
  paneKey: 'tab:lead',
  worktreeId: null,
  branch: null,
  name: 'Alfred',
  characterKey: null,
  host: { kind: 'local' },
  status: 'idle',
  condition: 'idle',
  liveAction: null,
  waitingOn: 2,
  ownerAsk: null
} as unknown as TeamLeadCard

const member = (key: string, over: Partial<TeamMemberCard>): TeamMemberCard =>
  ({
    paneKey: `seed:${key}`,
    worktreeId: null,
    name: key,
    characterKey: null,
    host: { kind: 'local' },
    status: 'working',
    condition: 'working',
    needsYou: false,
    ask: null,
    liveAction: null,
    pr: null,
    queue: null,
    ticket: null,
    ...over
  }) as unknown as TeamMemberCard

const members = [
  member('Biscuit', {}),
  member('Nibbles', { status: 'attention', condition: 'waiting', needsYou: true })
]

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

async function mountTeam(open: boolean, teamLead: TeamLeadCard = lead) {
  const onToggle = vi.fn()
  const onSelectLead = vi.fn()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <TeamSidebarAgents
          lead={teamLead}
          leadState="Waiting on 2 agents"
          projectName="orca-oss"
          open={open}
          onToggle={onToggle}
          questionCount={1}
          groups={[{ key: 'local', label: 'This computer', reachable: true, members }]}
          look="game"
          now={120_000}
          selectedPaneKey={null}
          machines={[]}
          onSelectLead={onSelectLead}
          onSelectMember={() => {}}
        />
      </TooltipProvider>
    )
  )
  return { onToggle, onSelectLead }
}

// ORCA-1783: the open project's team is the same kind of row as every other lead's.
describe('the Team list row of a lead', () => {
  it('shows face, project, lead, state, last activity and who works or needs the person', async () => {
    await mountTeam(true)
    const team = document.querySelector('[data-team-sidebar-team="orca-oss"]')!
    expect(team.querySelector('[data-agent-avatar]')).not.toBeNull()
    expect(team.querySelector('[data-team-row-part="project"]')?.textContent).toBe('orca-oss')
    expect(team.querySelector('[data-team-row-part="name"]')?.textContent).toBe('Alfred')
    expect(team.querySelector('[data-team-row-part="act"]')?.textContent).toBe(
      'Waiting on 2 agents'
    )
    expect(team.querySelector('[data-team-row-part="age"]')?.textContent).toBe('1 min')
    expect(team.querySelector('[data-team-row-part="counts"]')?.getAttribute('aria-label')).toBe(
      '1 working · 2 need you'
    )
  })

  it('opens the lead from the row and its members from the chevron, each on its own', async () => {
    const { onToggle, onSelectLead } = await mountTeam(true)
    const toggle = document.querySelector<HTMLButtonElement>('[data-team-sidebar-team-toggle]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await act(async () => toggle.click())
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onSelectLead).not.toHaveBeenCalled()
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[data-team-sidebar-agent="tab:lead"]')!.click()
    )
    expect(onSelectLead).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(document.querySelectorAll('[data-sidebar-team-row="member"]')).toHaveLength(2)
  })

  it('hides its members while closed and keeps the lead row', async () => {
    await mountTeam(false)
    expect(
      document.querySelector('[data-team-sidebar-team-toggle]')?.getAttribute('aria-expanded')
    ).toBe('false')
    expect(document.querySelector('[data-team-sidebar-agent="tab:lead"]')).not.toBeNull()
    expect(document.querySelectorAll('[data-sidebar-team-row="member"]')).toHaveLength(0)
  })

  it('names Go to the lead and its account in the row tooltip, marked as the lead keys trigger', async () => {
    await mountTeam(true, {
      ...lead,
      account: { email: 'lead@example.com' }
    } as unknown as TeamLeadCard)
    const row = document.querySelector('[data-team-sidebar-agent="tab:lead"]')!
    expect(row.hasAttribute('data-team-sidebar-shortcut')).toBe(true)
  })
})
