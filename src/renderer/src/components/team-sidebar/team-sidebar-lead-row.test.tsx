// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

const NOW = Date.now()
const LEAD_PANE = 'tab-lead:00000000-0000-4000-8000-000000000001'
const state: {
  agentStatusByPaneKey: Map<string, AgentStatusEntry>
  tabsByWorktree: Record<string, { id: string }[]>
} = { agentStatusByPaneKey: new Map(), tabsByWorktree: {} }

vi.mock('@/store', () => ({
  useAppStore: (pick: (s: unknown) => unknown) =>
    pick({ ...state, getKnownWorktreeById: () => null, openTaskPage: () => {} })
}))
vi.mock('@/components/team-panel/use-team-panel-look', () => ({ useTeamPanelLook: () => 'game' }))
vi.mock('./use-team-sidebar-team-open', () => ({
  useTeamSidebarTeamOpen: () => ({ open: true, toggle: () => {} })
}))
vi.mock('./use-team-sidebar-projects', () => ({ useTeamSidebarProjectQuestions: () => 0 }))
vi.mock('./use-team-sidebar-leads', () => ({ useTeamSidebarLeads: () => [] }))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({
  useSidebarTeamRosterStore: () => null
}))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [undefined] }))

const { TeamSidebarLeads } = await import('./TeamSidebarLeads')
const { SidebarTeamAgentRow } = await import('@/components/sidebar/SidebarTeamAgentRow')
const { sidebarTeamRowActivity } = await import('@/components/sidebar/sidebar-team-row-lines')

function entry(paneKey: string, over: Partial<AgentStatusEntry>): AgentStatusEntry {
  return {
    state: 'working',
    prompt: '',
    updatedAt: NOW - 1_000,
    stateStartedAt: NOW - 60_000,
    paneKey,
    stateHistory: [],
    ...over
  } as AgentStatusEntry
}

const member = (n: number, name: string, over: Partial<AgentStatusEntry> = {}) =>
  entry(`tab-m${n}:00000000-0000-4000-8000-00000000010${n}`, {
    worktreeId: `wt-m${n}`,
    orchestration: {
      taskId: `t${n}`,
      dispatchId: `d${n}`,
      parentPaneKey: LEAD_PANE,
      displayName: name
    },
    ...over
  })

const leadRow = (over: Partial<TeamSidebarLeadRow> = {}): TeamSidebarLeadRow => ({
  key: 'local:term_lead',
  hostId: 'local',
  handle: 'term_lead',
  paneKey: LEAD_PANE,
  worktreeId: 'wt-lead',
  label: 'Alfred',
  projectName: 'api-pagos-demo',
  hostLabel: null,
  since: null,
  unproven: false,
  current: false,
  team: null,
  offline: false,
  ...over
})

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})
beforeEach(() => {
  state.agentStatusByPaneKey = new Map()
  state.tabsByWorktree = {}
})

async function mount(node: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(<TooltipProvider>{node}</TooltipProvider>))
  return container
}

function seed(...entries: AgentStatusEntry[]): void {
  state.agentStatusByPaneKey = new Map(entries.map((one) => [one.paneKey, one]))
}

const rowText = (row: Element): Record<string, string | null> => ({
  name: row.querySelector('[data-team-row-part="name"]')?.textContent ?? null,
  ticket: row.querySelector('[data-team-row-ticket]')?.textContent ?? null,
  act: row.querySelector('[data-team-row-part="act"]')?.textContent ?? null
})

describe("another lead's team row", () => {
  // Why: Clara read "Clara" + "PAY-1" + "Running a command" open, "Clara · PAY-1" + "Working" closed.
  it("draws a member as the open team's row does: name, ticket and what it does", async () => {
    seed(
      entry(LEAD_PANE, { state: 'done' }),
      member(1, 'Clara · PAY-1', { toolName: 'Bash', toolInput: 'pnpm test' })
    )
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow()]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )
    const closed = view.querySelector('[data-team-sidebar-lead-member]')!
    const openCard = {
      paneKey: 'open:clara',
      worktreeId: null,
      name: 'Clara',
      characterKey: null,
      host: { kind: 'local' },
      status: 'working',
      condition: 'working',
      needsYou: false,
      ask: null,
      liveAction: { kind: 'tool', tool: 'Bash', detail: 'pnpm test' },
      pr: null,
      ticket: { identifier: 'PAY-1', title: null, url: null, statusGroup: null }
    } as unknown as TeamMemberCard
    const openRow = { role: 'member' as const, card: openCard }
    const open = await mount(
      <SidebarTeamAgentRow
        row={openRow}
        look="game"
        showPr
        now={NOW}
        since={NOW - 60_000}
        child
        lines={{ activity: sidebarTeamRowActivity(openRow), extra: null }}
      />
    )

    expect(rowText(closed)).toEqual({ name: 'Clara', ticket: 'PAY-1', act: 'Running a command' })
    expect(rowText(closed)).toEqual(rowText(open))
  })

  // Why: api-pagos-demo's lead read Ready with no count while its two open members read Working.
  it('counts and words the lead by the members it shows when its host counts none', async () => {
    seed(entry(LEAD_PANE, { state: 'done' }), member(1, 'Clara · PAY-1'), member(2, 'Moss · PAY-2'))
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow()]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )
    const team = view.querySelector('[data-team-sidebar-team="api-pagos-demo"]')!
    const lead = team.querySelector('[data-team-sidebar-lead]')!

    expect(team.querySelectorAll('[data-team-sidebar-lead-member]')).toHaveLength(2)
    expect(lead.querySelector('[data-team-row-part="act"]')?.textContent).toBe(
      'Waiting on 2 agents'
    )
    expect(team.querySelector('[data-team-row-part="counts"]')?.getAttribute('aria-label')).toBe(
      '2 working'
    )
  })

  const leadReading = (view: HTMLElement) => {
    const team = view.querySelector('[data-team-sidebar-team="api-pagos-demo"]')!
    return {
      words: team.querySelector('[data-team-sidebar-lead] [data-team-row-part="act"]')?.textContent,
      counts:
        team.querySelector('[data-team-row-part="counts"]')?.getAttribute('aria-label') ?? null,
      members: [...team.querySelectorAll('[data-team-sidebar-lead-member]')].map(
        (row) => rowText(row).act
      )
    }
  }

  // ORCA-1783: a row kept badge 2 while its members read one working and one finished.
  it("reads the members it shows, not its host's stale high count, when it shows them all", async () => {
    seed(
      entry(LEAD_PANE, { state: 'done' }),
      member(1, 'Clara · PAY-1', { toolName: 'Bash' }),
      member(2, 'Moss · PAY-2', { state: 'done' })
    )
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow({ team: { members: 2, working: 2, waiting: 1 } })]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )

    expect(leadReading(view)).toEqual({
      words: 'Waiting on 1 agent',
      counts: '1 working',
      members: ['Running a command', 'Done']
    })
  })

  // ORCA-1783: Ready and no count over two working members, the host's read 30 s behind them.
  it("reads the members it shows, not its host's stale low count, when it shows them all", async () => {
    seed(
      entry(LEAD_PANE, { state: 'done' }),
      member(1, 'Clara · PAY-1', { toolName: 'Bash' }),
      member(2, 'Moss · PAY-2', { toolName: 'Bash' })
    )
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow({ team: { members: 2, working: 0, waiting: 0 } })]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )

    expect(leadReading(view)).toEqual({
      words: 'Waiting on 2 agents',
      counts: '2 working',
      members: ['Running a command', 'Running a command']
    })
  })

  it('adds the host count only for the members this window does not show', async () => {
    seed(entry(LEAD_PANE, { state: 'done' }), member(1, 'Clara · PAY-1', { state: 'done' }))
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow({ team: { members: 3, working: 2, waiting: 0 } })]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )

    expect(leadReading(view)).toMatchObject({ words: 'Waiting on 2 agents', counts: '2 working' })
    expect(view.querySelector('[data-team-sidebar-lead-unseen]')?.textContent).toBe(
      '2 more not shown here'
    )
  })

  // ORCA-1783: after a restart Bruno read "En reposo" while his lead's row and host said waiting 1.
  it('shows a member restored waiting for the person as waiting, never idle, as its host counts it', async () => {
    seed(
      entry(LEAD_PANE, { state: 'done' }),
      member(1, 'Bruno · RES-3', { state: 'waiting', toolName: 'Bash', restoredUnconfirmed: true })
    )
    const view = await mount(
      <TeamSidebarLeads
        rows={[
          leadRow({
            projectName: 'app-reservas-demo',
            team: { members: 1, working: 0, waiting: 1 }
          })
        ]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )
    const row = view.querySelector('[data-team-sidebar-lead-member]')!
    const team = view.querySelector('[data-team-sidebar-team="app-reservas-demo"]')!

    expect(rowText(row).act).not.toBe('Idle')
    expect(row.querySelector('[data-asks]')).not.toBeNull()
    expect(team.querySelector('[data-team-row-part="counts"]')?.getAttribute('aria-label')).toBe(
      '1 needs you'
    )
  })

  // Why: under an offline host, members still read Working and Waiting for you with live marks.
  it('shows no live state for the members of a lead whose host is offline', async () => {
    seed(
      entry(LEAD_PANE, { state: 'done' }),
      member(1, 'Clara · PAY-1', { toolName: 'Bash' }),
      member(2, 'Fern · PAY-3', { state: 'waiting' })
    )
    const view = await mount(
      <TeamSidebarLeads
        rows={[leadRow({ offline: true })]}
        openTeamStatus={null}
        openLeadName={null}
        now={NOW}
        onSelect={() => {}}
      />
    )
    const rows = [...view.querySelectorAll('[data-team-sidebar-lead-member]')]

    expect(rows.map((row) => rowText(row).act)).toEqual(['Host unreachable', 'Host unreachable'])
    expect(rows.some((row) => row.querySelector('[data-asks]'))).toBe(false)
    expect(view.textContent).not.toMatch(/Working|Waiting for you|Running a command/)
  })
})
