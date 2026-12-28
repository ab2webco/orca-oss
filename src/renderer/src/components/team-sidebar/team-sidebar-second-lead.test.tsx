// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import {
  DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS,
  type TeamSidebarProjectPrefs
} from '../../../../shared/team-sidebar-project-prefs'
import { teamSidebarLeadRowsListed, type TeamSidebarLeadRow } from './team-sidebar-leads'

const NOW = Date.now()
const HERE_PANE = 'tab-here:00000000-0000-4000-8000-000000000001'
const THERE_PANE = 'tab-there:00000000-0000-4000-8000-000000000002'

const hoisted = vi.hoisted(() => ({
  statuses: new Map<string, unknown>(),
  leads: [] as unknown[],
  roster: null as unknown
}))

const prefsStore = create<{ prefs: TeamSidebarProjectPrefs }>(() => ({
  prefs: DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS
}))

vi.mock('./team-sidebar-project-prefs-store', () => ({
  useTeamSidebarProjectPrefs: () => prefsStore((s) => s.prefs),
  updateTeamSidebarProjectPrefs: (
    change: (prefs: TeamSidebarProjectPrefs) => TeamSidebarProjectPrefs
  ) => prefsStore.setState((s) => ({ prefs: change(s.prefs) }))
}))
vi.mock('@/store', () => ({
  useAppStore: (pick: (s: unknown) => unknown) =>
    pick({
      agentStatusByPaneKey: hoisted.statuses,
      tabsByWorktree: {},
      getKnownWorktreeById: () => null,
      openTaskPage: () => {}
    })
}))
vi.mock('./AgentAvatar', () => ({
  AgentAvatar: ({ status }: { status: string }) => <i data-avatar-status={status} />
}))
vi.mock('@/components/team-panel/use-team-panel-look', () => ({ useTeamPanelLook: () => 'game' }))
// Why: two open owner questions on the open project, as every host's Inbox reads them.
vi.mock('./use-team-sidebar-projects', () => ({
  useTeamSidebarProjectQuestions: (name: string) => (name === 'api-pagos-demo' ? 2 : 0)
}))
vi.mock('./use-team-sidebar-leads', () => ({ useTeamSidebarLeads: () => hoisted.leads }))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({
  useSidebarTeamRosterStore: (pick: (s: unknown) => unknown) => pick({ model: hoisted.roster })
}))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [undefined] }))

const { TeamSidebarLeads, WorkspacesLeads } = await import('./TeamSidebarLeads')

const lead = (over: Partial<TeamSidebarLeadRow>): TeamSidebarLeadRow => ({
  key: 'local:term_here',
  hostId: 'local',
  handle: 'term_here',
  paneKey: HERE_PANE,
  worktreeId: 'wt-here',
  label: 'Alfred',
  projectName: 'api-pagos-demo',
  hostLabel: null,
  since: null,
  unproven: false,
  current: true,
  team: null,
  offline: false,
  ...over
})
const here = lead({})
const there = lead({
  key: 'runtime:m1:term_there',
  hostId: 'runtime:m1',
  handle: 'term_there',
  paneKey: THERE_PANE,
  worktreeId: 'wt-there',
  label: 'Bruno',
  hostLabel: 'm1'
})

const status = (paneKey: string, state: AgentStatusEntry['state']): [string, AgentStatusEntry] => [
  paneKey,
  {
    state,
    prompt: '',
    updatedAt: NOW - 1_000,
    stateStartedAt: NOW - 60_000,
    paneKey,
    stateHistory: []
  } as AgentStatusEntry
]

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})
beforeEach(() => {
  prefsStore.setState({ prefs: DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS })
  hoisted.statuses = new Map([status(HERE_PANE, 'waiting'), status(THERE_PANE, 'working')])
  hoisted.leads = []
  hoisted.roster = null
})

async function mount(node: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(<TooltipProvider>{node}</TooltipProvider>))
  return container
}

const rowOf = (view: HTMLElement, key: string): HTMLElement => {
  const button = view.querySelector(`[data-team-sidebar-lead="${key}"]`)
  const team = button?.closest('[data-team-sidebar-team]')
  if (!(button instanceof HTMLElement) || !(team instanceof HTMLElement)) {
    throw new Error(`no row ${key}`)
  }
  return team
}

const read = (team: HTMLElement) => ({
  name: team.querySelector('[data-team-row-part="name"]')?.textContent ?? null,
  status: team.querySelector('[data-avatar-status]')?.getAttribute('data-avatar-status') ?? null,
  current: team.querySelector('[data-current="true"]') !== null,
  open: team.getAttribute('data-open'),
  counts: team.querySelector('[data-team-row-part="counts"]')?.getAttribute('aria-label') ?? null
})

// ORCA-1783 review: a second lead of the open project on a paired host was drawn as the open team.
describe('a second lead of the open project, on another host', () => {
  it('keeps its own name and status in Workspaces, not the open team lead', async () => {
    hoisted.leads = [here, there]
    // Why: the workspace list draws this computer's lead as its worktree's team row.
    hoisted.roster = { lead: { paneKey: HERE_PANE, name: 'Alfred', status: 'attention' } }
    const view = await mount(<WorkspacesLeads />)

    expect(view.querySelectorAll('[data-team-sidebar-lead]')).toHaveLength(1)
    expect(read(rowOf(view, there.key))).toMatchObject({
      name: 'Bruno',
      status: 'working',
      current: false
    })
  })

  it('is one row of its own in the Team list: one highlighted row, its own chevron, the questions once', async () => {
    const view = await mount(
      <TeamSidebarLeads
        rows={teamSidebarLeadRowsListed([here, there], null)}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )
    const first = () => read(rowOf(view, here.key))
    const second = () => read(rowOf(view, there.key))

    expect(view.querySelectorAll('[data-current="true"]')).toHaveLength(1)
    expect(first()).toMatchObject({ name: 'Alfred', current: true, open: 'true' })
    expect(second()).toMatchObject({ name: 'Bruno', status: 'working', current: false })
    expect(first().counts).toContain('2')
    expect(second().counts ?? '').not.toContain('2')

    const toggle = rowOf(view, there.key).querySelector('[data-team-sidebar-team-toggle]')
    await act(async () => (toggle as HTMLElement).click())
    expect(second().open).toBe('true')
    expect(first().open).toBe('true')

    const closeFirst = rowOf(view, here.key).querySelector('[data-team-sidebar-team-toggle]')
    await act(async () => (closeFirst as HTMLElement).click())
    expect(first().open).toBe('false')
    expect(second().open).toBe('true')
  })
})
