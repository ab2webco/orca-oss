// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import {
  TeamSidebarWorkingNow,
  teamSidebarWorkingSummary,
  unseenWorkingOf
} from './team-sidebar-working-now'

vi.mock('./team-sidebar-agent-tabs', () => ({
  TeamSidebarAgentTabs: ({
    worktreeId,
    show,
    hide
  }: {
    worktreeId: string
    show: string
    hide?: ReadonlySet<string>
  }) => (
    <div data-testid="agent-tabs" data-hide={[...(hide ?? [])].join(',')}>
      {`${worktreeId}:${show}`}
    </div>
  )
}))

afterEach(cleanup)

const lead: TeamSidebarLeadRow = {
  key: 'runtime:m1:term_l',
  hostId: 'runtime:m1',
  handle: 'term_l',
  paneKey: 'lead:1',
  worktreeId: 'w-lead',
  label: 'Run home',
  projectName: 'orca-oss',
  hostLabel: 'm1',
  since: null,
  unproven: false,
  current: false,
  team: { members: 4, working: 3, waiting: 0 },
  offline: false
}

function row(name: string, over: Partial<TeamSidebarProjectRow>): TeamSidebarProjectRow {
  return {
    key: name,
    repoId: `r-${name}`,
    repoIds: [`r-${name}`],
    localRepoId: `r-${name}`,
    name,
    workspaceCount: 1,
    latestWorktreeId: null,
    hosts: [{ hostId: 'local', label: 'This Mac', count: 1 }],
    worktrees: [{ id: `w-${name}`, hostId: 'local' }],
    lastActivityAt: 0,
    working: 0,
    needsYou: 0,
    hasLead: false,
    leads: [],
    unseen: { working: 0, waiting: 0 },
    ...over
  }
}

const live = {
  byWorktree: new Map([
    ['w-koombea-ci', { working: 1, waiting: 1 }],
    ['w-lead', { working: 1, waiting: 0 }]
  ]),
  membersByLeadPane: new Map([['lead:1', { members: 1, working: 1, waiting: 0 }]]),
  offlineMembers: new Set<string>()
}

const NONE: ReadonlySet<string> = new Set()

describe('TeamSidebarWorkingNow', () => {
  const rows = [
    row('koombea-ci', { working: 1 }),
    row('orca-oss', {
      working: 4,
      hasLead: true,
      leads: [lead],
      worktrees: [{ id: 'w-lead', hostId: 'runtime:m1' }]
    }),
    row('quiet', {})
  ]

  it('reads every busy project on one line, folded until opened', () => {
    const { container } = render(
      <TeamSidebarWorkingNow
        rows={rows}
        shownBelow={NONE}
        live={live}
        now={0}
        onSelectLead={vi.fn()}
      />
    )

    const line = container.querySelector('[data-team-sidebar-working-now]')
    expect(line?.getAttribute('data-team-sidebar-working-now')).toBe('5')
    expect(line?.textContent).toContain('5 working')
    expect(line?.textContent).toContain('· koombea-ci · orca-oss 4')
    expect(screen.queryByTestId('agent-tabs')).toBeNull()
  })

  // Why (ORCA-1783): "1 working · docs" over docs under Active now named it twice.
  it('names only the busy projects the list below does not show, and still lists every tab', () => {
    const { container } = render(
      <TeamSidebarWorkingNow
        rows={rows}
        shownBelow={new Set(['koombea-ci'])}
        live={live}
        now={0}
        onSelectLead={vi.fn()}
      />
    )
    const line = container.querySelector('[data-team-sidebar-working-now] button')!
    expect(line.textContent).toBe('5 working· orca-oss 4')

    cleanup()
    const all = render(
      <TeamSidebarWorkingNow
        rows={rows}
        shownBelow={new Set(['koombea-ci', 'orca-oss'])}
        live={live}
        now={0}
        onSelectLead={vi.fn()}
      />
    )
    const button = all.container.querySelector('[data-team-sidebar-working-now] button')!
    expect(button.textContent).toBe('5 working')
    fireEvent.click(button)
    expect(screen.getAllByTestId('agent-tabs')).toHaveLength(2)
  })

  it("opens to each workspace's working tabs and a lead's unseen members", () => {
    const onSelectLead = vi.fn()
    const { container } = render(
      <TeamSidebarWorkingNow
        rows={rows}
        shownBelow={NONE}
        live={live}
        now={0}
        onSelectLead={onSelectLead}
      />
    )

    fireEvent.click(container.querySelector('[data-team-sidebar-working-now] button')!)

    expect(screen.getAllByTestId('agent-tabs').map((one) => one.textContent)).toEqual([
      'w-koombea-ci:working',
      'w-lead:working'
    ])
    const team = container.querySelector('[data-team-sidebar-working-team]')
    expect(team?.textContent).toBe("2 in Run home's team")
    fireEvent.click(team!)
    expect(onSelectLead).toHaveBeenCalledWith(lead)
  })

  // Why: an offline host's lead's member read unreachable in its row, yet the list showed it working.
  it("leaves an offline host's lead's members out of the tabs it opens to", () => {
    const { container } = render(
      <TeamSidebarWorkingNow
        rows={rows}
        shownBelow={NONE}
        live={{ ...live, offlineMembers: new Set(['tab-m1:leaf']) }}
        now={0}
        onSelectLead={vi.fn()}
      />
    )
    fireEvent.click(container.querySelector('[data-team-sidebar-working-now] button')!)

    const tabs = screen.getAllByTestId('agent-tabs')
    expect(tabs.length).toBeGreaterThan(0)
    expect(tabs.map((one) => one.getAttribute('data-hide'))).toEqual(tabs.map(() => 'tab-m1:leaf'))
  })

  it('draws nothing while no agent works', () => {
    const { container } = render(
      <TeamSidebarWorkingNow
        rows={[row('quiet', {})]}
        shownBelow={NONE}
        live={live}
        now={0}
        onSelectLead={vi.fn()}
      />
    )

    expect(container.innerHTML).toBe('')
  })
})

describe('working summary helpers', () => {
  it('names each busy project with its count past one', () => {
    expect(
      teamSidebarWorkingSummary([
        { name: 'a', working: 1 },
        { name: 'b', working: 0 },
        { name: 'c', working: 3 }
      ])
    ).toBe('a · c 3')
  })

  it('counts no unseen member for a lead whose host does not count', () => {
    expect(unseenWorkingOf({ ...lead, team: null }, live)).toBe(0)
    expect(unseenWorkingOf(lead, live)).toBe(2)
  })
})
