// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamSidebarLive } from './team-sidebar-live'

const state = { sidebarWidth: 280 }
vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select(state)
}))
vi.mock('./team-sidebar-agent-tabs', () => ({
  TeamSidebarAgentTabs: ({ worktreeId }: { worktreeId: string }) => (
    <div data-testid="agent-tabs">{worktreeId}</div>
  )
}))

const NOW = Date.UTC(2026, 11, 15, 17, 20)
const DAY = 24 * 60 * 60 * 1000
const set = vi.fn(async () => undefined)
let saved: unknown = undefined

function row(name: string, over: Partial<TeamSidebarProjectRow> = {}): TeamSidebarProjectRow {
  return {
    key: name,
    repoId: `r-${name}`,
    repoIds: [`r-${name}`],
    name,
    workspaceCount: 2,
    latestWorktreeId: `w-${name}`,
    hosts: [{ hostId: 'local', label: 'This Mac', count: 2 }],
    worktrees: [{ id: `w-${name}`, hostId: 'local' }],
    lastActivityAt: NOW - 30 * DAY,
    working: 0,
    needsYou: 0,
    hasLead: false,
    leads: [],
    unseen: { working: 0, waiting: 0 },
    ...over
  }
}

const ROWS = [
  row('koombea-ci', { working: 1, needsYou: 1, lastActivityAt: NOW - 60_000 }),
  row('orca-oss', {
    working: 3,
    hasLead: true,
    lastActivityAt: NOW - 1_000,
    hosts: [
      { hostId: 'local', label: 'This Mac', count: 1 },
      { hostId: 'runtime:m1', label: 'm1', count: 4 }
    ]
  }),
  row('site', { lastActivityAt: NOW - 2 * DAY }),
  row('zeta')
]

const LIVE: TeamSidebarLive = {
  byWorktree: new Map([['w-koombea-ci', { working: 1, waiting: 1 }]]),
  membersByLeadPane: new Map()
}

async function renderSection(onSelect = vi.fn()) {
  vi.resetModules()
  const { TeamSidebarProjectsSection } = await import('./team-sidebar-projects')
  const { TooltipProvider } = await import('@/components/ui/tooltip')
  const view = render(
    <TooltipProvider>
      <TeamSidebarProjectsSection
        rows={ROWS}
        live={LIVE}
        currentKey="koombea-ci"
        now={NOW}
        onSelect={onSelect}
      />
    </TooltipProvider>
  )
  // Why: the saved prefs load from the UI state once.
  await act(async () => undefined)
  return view
}

const heading = (container: HTMLElement): string =>
  container.querySelector('[data-team-sidebar-section="projects"] h3')?.textContent ?? ''

const rowNames = (container: HTMLElement): string[] =>
  [...container.querySelectorAll('[data-team-sidebar-project-row]')].map(
    (one) => one.getAttribute('data-team-sidebar-project-row') ?? ''
  )

beforeEach(() => {
  saved = undefined
  set.mockClear()
  Object.assign(window, {
    api: { ui: { get: async () => ({ teamSidebarProjects: saved }), set } }
  })
})
afterEach(cleanup)

describe('TeamSidebarProjectsSection', () => {
  it('groups projects by activity with Others folded, and each row says what happens', async () => {
    const { container } = await renderSection()

    expect(heading(container)).toBe('Projects4')
    const groups = [...container.querySelectorAll('[data-team-sidebar-project-group]')].map((one) =>
      one.getAttribute('data-team-sidebar-project-group')
    )
    expect(groups).toEqual(['active', 'recent', 'others'])
    expect(rowNames(container)).toEqual(['orca-oss', 'koombea-ci', 'site'])
    const koombea = container.querySelector('[data-team-sidebar-project-row="koombea-ci"]')
    expect(koombea?.querySelector('[data-team-sidebar-project-working]')?.textContent).toBe('1')
    // Why the attribute: the needs-you mark draws its own '?' glyph beside the count.
    expect(
      koombea
        ?.querySelector('[data-team-sidebar-project-needs-you]')
        ?.getAttribute('data-team-sidebar-project-needs-you')
    ).toBe('1')
    // Why: the workspace count moved to the hover title; the second line names the hosts.
    expect(koombea?.querySelector('button')?.getAttribute('title')).toBe(
      'koombea-ci\n2 workspaces: This Mac 2'
    )
    expect(
      container.querySelector(
        '[data-team-sidebar-project-row="orca-oss"] [data-team-sidebar-project-hosts]'
      )?.textContent
    ).toBe('This Mac · m1')
  })

  it('names each chip in its hover title, so two chips with one count never read as one action', async () => {
    const { container } = await renderSection()

    const titles = [...container.querySelectorAll('[data-team-sidebar-project-chip]')].map((one) =>
      one.getAttribute('title')
    )
    expect(titles).toEqual([
      'All: 4 projects',
      'Active: 2 projects',
      'With lead: 1 project',
      'Recent: 3 projects'
    ])
  })

  // Why (ORCA-1783): beside the search, the host select read 'All ho…'; the owner called it very bad.
  it('keeps the host filter in the heading and names a chosen host whole on its own chip', async () => {
    saved = { chip: 'all', hostId: 'runtime:m1', pinned: [], othersOpen: false }
    const { container } = await renderSection()

    const filter = container.querySelector('[data-team-sidebar-host-filter]')
    expect(filter?.closest('h3')).not.toBeNull()
    expect(filter?.getAttribute('aria-label')).toBe('Host: m1')
    const chip = container.querySelector('[data-team-sidebar-host-chip]')
    expect(chip?.textContent).toBe('m1')
    expect(rowNames(container)).toEqual(['orca-oss'])

    fireEvent.click(chip!)

    expect(container.querySelector('[data-team-sidebar-host-chip]')).toBeNull()
    expect(set).toHaveBeenLastCalledWith({
      teamSidebarProjects: { chip: 'all', hostId: null, pinned: [], othersOpen: false }
    })
  })

  it('reads N of total with a chip on, as one flat list, and saves the chip', async () => {
    const { container } = await renderSection()

    fireEvent.click(container.querySelector('[data-team-sidebar-project-chip="active"]')!)

    expect(heading(container)).toBe('Projects2 of 4')
    expect(container.querySelector('[data-team-sidebar-project-group]')).toBeNull()
    expect(rowNames(container)).toEqual(['orca-oss', 'koombea-ci'])
    expect(set).toHaveBeenLastCalledWith({
      teamSidebarProjects: { chip: 'active', hostId: null, pinned: [], othersOpen: false }
    })
  })

  it('opens Others and pins a project on top, keeping both', async () => {
    const { container } = await renderSection()

    fireEvent.click(container.querySelector('[data-team-sidebar-project-group="others"]')!)
    expect(rowNames(container)).toContain('zeta')

    fireEvent.click(
      container.querySelector(
        '[data-team-sidebar-project-row="zeta"] [data-team-sidebar-project-pin]'
      )!
    )

    expect(
      container
        .querySelector('[data-team-sidebar-project-group]')
        ?.getAttribute('data-team-sidebar-project-group')
    ).toBe('pinned')
    expect(rowNames(container)[0]).toBe('zeta')
    expect(set).toHaveBeenLastCalledWith({
      teamSidebarProjects: { chip: 'all', hostId: null, pinned: ['zeta'], othersOpen: true }
    })
  })

  it('restores the saved chip on mount', async () => {
    saved = { chip: 'lead', hostId: null, pinned: [], othersOpen: false }

    const { container } = await renderSection()

    expect(rowNames(container)).toEqual(['orca-oss'])
  })

  it('opens a project with no lead to its agent tabs, and never one with a lead', async () => {
    const onSelect = vi.fn()
    const { container } = await renderSection(onSelect)

    expect(container.querySelector('[data-team-sidebar-project-toggle="orca-oss"]')).toBeNull()
    fireEvent.click(container.querySelector('[data-team-sidebar-project-toggle="koombea-ci"]')!)

    expect(screen.getByTestId('agent-tabs').textContent).toBe('w-koombea-ci')
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('[data-team-sidebar-project="r-orca-oss"]')!)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'orca-oss' }))
  })

  it('says when a search matches nothing', async () => {
    const { container } = await renderSection()

    fireEvent.change(container.querySelector('[data-team-sidebar-project-search]')!, {
      target: { value: 'nope' }
    })

    expect(container.querySelector('[data-team-sidebar-projects-empty]')?.textContent).toBe(
      'No project matches “nope”'
    )
    expect(heading(container)).toBe('Projects0 of 4')
  })
})
