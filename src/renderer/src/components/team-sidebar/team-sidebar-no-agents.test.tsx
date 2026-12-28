// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

const openTaskPage = vi.fn()
vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string) => fallback,
  getIntlLocale: () => 'en'
}))
vi.mock('@/store', () => ({
  useAppStore: (pick: (state: unknown) => unknown) =>
    pick({ getKnownWorktreeById: () => null, openTaskPage })
}))
vi.mock('@/components/team-scene/team-scene-hit', () => ({
  TEAM_ROW_LIT_CLASS: '',
  useTeamSceneHoverRow: () => ({ lit: false, rowProps: {} })
}))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({ useSidebarTeamRowSince: () => null }))
vi.mock('@/components/sidebar/SidebarTeamAgentRow', () => ({
  SidebarTeamAgentRow: () => <span>Lead</span>
}))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [undefined] }))
vi.mock('./team-sidebar-lead-home', () => ({ useAgentHomePaneKey: () => null }))
vi.mock('./TeamSidebarMemberActions', () => ({ TeamSidebarMemberActions: () => null }))
vi.mock('./team-sidebar-host-header', () => ({
  TeamSidebarHostHeader: () => null,
  teamMachineOfGroup: () => null
}))

const { TeamSidebarAgents } = await import('./team-sidebar-sections')
const { AgentHomeNow } = await import('./agent-home-now')

const lead = {
  paneKey: 'tab:lead',
  worktreeId: null,
  branch: null,
  name: 'Alfred',
  characterKey: null
} as unknown as TeamLeadCard

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

async function mount(node: React.ReactNode): Promise<ReturnType<typeof createRoot>> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(node))
  return root
}

const teamBlock = (
  <TeamSidebarAgents
    lead={lead}
    leadState="Ready"
    projectName="orca-oss"
    open
    onToggle={() => {}}
    questionCount={0}
    groups={[]}
    look="plain"
    now={0}
    selectedPaneKey={null}
    machines={[]}
    onSelectLead={() => {}}
    onSelectMember={() => {}}
  />
)

describe('the Team block with no members', () => {
  it('offers only the start action, with no "No agents yet" text to cut at a narrow width', async () => {
    await mount(teamBlock)
    const line = document.querySelector('[data-team-sidebar-no-agents]')
    expect(line?.textContent).toBe('Start from a ticket')
    const start = document.querySelector<HTMLButtonElement>('[data-team-sidebar-start-work]')
    await act(async () => start?.click())
    expect(openTaskPage).toHaveBeenCalledTimes(1)
  })

  it("leaves the action to the lead's Home while its empty block shows, and takes it back when the Home closes", async () => {
    await mount(teamBlock)
    const home = await mount(<AgentHomeNow leadKey="tab:lead" members={[]} now={0} />)
    expect(document.querySelectorAll('[data-agent-home-empty="members"]')).toHaveLength(1)
    expect(document.querySelector('[data-team-sidebar-no-agents]')).toBeNull()
    await act(async () => home.unmount())
    expect(document.querySelector('[data-team-sidebar-start-work]')).not.toBeNull()
  })

  it("keeps the action when the Home shows another lead's team", async () => {
    await mount(teamBlock)
    await mount(<AgentHomeNow leadKey="tab:other-lead" members={[]} now={0} />)
    expect(document.querySelector('[data-team-sidebar-start-work]')).not.toBeNull()
  })
})
