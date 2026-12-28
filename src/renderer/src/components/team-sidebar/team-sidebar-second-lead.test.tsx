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
  roster: null as unknown,
  agent: null as unknown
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
vi.mock('./use-team-sidebar-agent', () => ({ useTeamSidebarAgent: () => hoisted.agent }))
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
const unmountAll = async () => act(async () => roots.splice(0).forEach((root) => root.unmount()))
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})
beforeEach(() => {
  prefsStore.setState({ prefs: DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS })
  hoisted.statuses = new Map([status(HERE_PANE, 'waiting'), status(THERE_PANE, 'working')])
  hoisted.leads = []
  hoisted.roster = null
  hoisted.agent = null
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

const list = (rows: readonly TeamSidebarLeadRow[]) =>
  mount(
    <TeamSidebarLeads
      rows={rows}
      openTeamStatus={null}
      openLeadName={null}
      now={NOW}
      onSelect={() => {}}
    />
  )
const toggle = async (view: HTMLElement, key: string) => {
  const button = rowOf(view, key).querySelector('[data-team-sidebar-team-toggle]')
  await act(async () => (button as HTMLElement).click())
}

// ORCA-1783, third review: the same two-leads case on the highlight and the open state.
describe('two leads of one project', () => {
  it('highlights the second lead when it is the one clicked, not the first', async () => {
    hoisted.agent = { kind: 'lead', paneKey: THERE_PANE, worktreeId: 'wt-there' }
    const view = await list(teamSidebarLeadRowsListed([here, there], null))

    expect(read(rowOf(view, there.key)).current).toBe(true)
    expect(read(rowOf(view, here.key)).current).toBe(false)
  })

  it('opens and closes each lead of a project that is not open on its own', async () => {
    const away = [here, there].map((row) => ({ ...row, current: false, projectName: 'cineco' }))
    const view = await list(away)

    await toggle(view, there.key)
    expect(read(rowOf(view, there.key)).open).toBe('true')
    expect(read(rowOf(view, here.key)).open).toBe('false')
  })

  it('keeps a choice saved by project name until the lead has one of its own', async () => {
    prefsStore.setState({ prefs: { ...DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS, teamsOpen: ['cineco'] } })
    const away = [here, there].map((row) => ({ ...row, current: false, projectName: 'cineco' }))
    const view = await list(away)

    expect(read(rowOf(view, here.key)).open).toBe('true')
    await toggle(view, there.key)
    expect(read(rowOf(view, there.key)).open).toBe('false')
    expect(read(rowOf(view, here.key)).open).toBe('true')
  })

  it('keeps a lead closed when it stops being the second lead, as before the team read', async () => {
    // Why: the team read drew this computer's lead, so the other is the second lead; it is closed.
    let view = await list(teamSidebarLeadRowsListed([here, there], HERE_PANE))
    await toggle(view, there.key)
    await toggle(view, there.key)
    expect(read(rowOf(view, there.key)).open).toBe('false')
    await unmountAll()

    // Why: before the next read, the project's first listed lead is the team's row, open by default.
    view = await list(teamSidebarLeadRowsListed([there, here], null))
    expect(read(rowOf(view, there.key)).open).toBe('false')
  })

  it('lists both when the team read names neither, so neither is hidden or drawn twice', () => {
    const rows = teamSidebarLeadRowsListed(
      [here, there],
      'tab-x:00000000-0000-4000-8000-00000000000f'
    )
    expect(rows.map((row) => row.key)).toEqual([here.key, there.key])
    expect(rows.every((row) => row.secondLead)).toBe(true)
  })
})
