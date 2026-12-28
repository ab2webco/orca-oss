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
    localRepoId: `r-${name}`,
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
  membersByLeadPane: new Map(),
  offlineMembers: new Set<string>()
}

async function renderSection(onSelect = vi.fn(), rows: TeamSidebarProjectRow[] = ROWS) {
  vi.resetModules()
  const { TeamSidebarProjectsSection } = await import('./team-sidebar-projects')
  const view = render(
    <TeamSidebarProjectsSection rows={rows} live={LIVE} now={NOW} onSelect={onSelect} />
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
    expect(rowNames(container)).toEqual(['koombea-ci', 'orca-oss', 'site'])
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
    ).toBe('m1')
    // Why: only a row on another host names it; the hover title keeps every place.
    expect(koombea?.querySelector('[data-team-sidebar-project-hosts]')?.textContent).toBe('2 tabs')
  })

  it('draws no search field and no chips: the rail Search finds a project by name', async () => {
    const { container } = await renderSection()

    expect(container.querySelector('[data-team-sidebar-project-search]')).toBeNull()
    expect(container.querySelector('[data-team-sidebar-project-chip]')).toBeNull()
    expect(container.querySelector('[role="radiogroup"]')).toBeNull()
  })

  it('lists every project whatever chip an older version saved', async () => {
    saved = { chip: 'lead', hostId: null, pinned: [], othersOpen: true }

    const { container } = await renderSection()

    expect(heading(container)).toBe('Projects4')
    expect(rowNames(container)).toEqual(['koombea-ci', 'orca-oss', 'site', 'zeta'])
  })

  it('offers the host menu only when the projects span two hosts', async () => {
    const { container } = await renderSection()
    expect(container.querySelector('[data-team-sidebar-host-filter]')).not.toBeNull()
    cleanup()

    const oneHost = ROWS.map((one) => ({
      ...one,
      hosts: [{ hostId: 'local', label: 'This Mac', count: 1 }]
    }))
    const single = await renderSection(vi.fn(), oneHost)

    expect(single.container.querySelector('[data-team-sidebar-host-filter]')).toBeNull()
    // Why: one host on every row says nothing; the line would repeat it under each name.
    const lines = [...single.container.querySelectorAll('[data-team-sidebar-project-hosts]')]
    expect(lines.map((one) => one.textContent)).toEqual(['2 tabs'])
  })

  it('reads a saved host as All hosts once the projects span one host', async () => {
    saved = { chip: 'all', hostId: 'runtime:m1', pinned: [], othersOpen: true }
    const oneHost = [row('site', { lastActivityAt: NOW - DAY }), row('zeta')]

    const { container } = await renderSection(vi.fn(), oneHost)

    expect(heading(container)).toBe('Projects2')
    expect(rowNames(container)).toEqual(['site', 'zeta'])
  })

  it('draws a group heading only with two groups, and Others keeps its toggle', async () => {
    const oneGroup = await renderSection(vi.fn(), [
      row('site', { lastActivityAt: NOW - DAY }),
      row('docs', { lastActivityAt: NOW - 2 * DAY })
    ])
    expect(oneGroup.container.querySelector('[data-team-sidebar-project-group]')).toBeNull()
    expect(rowNames(oneGroup.container)).toEqual(['site', 'docs'])
    cleanup()

    const onlyOthers = await renderSection(vi.fn(), [row('zeta'), row('alpha')])
    const others = onlyOthers.container.querySelector('[data-team-sidebar-project-group]')
    expect(others?.getAttribute('data-team-sidebar-project-group')).toBe('others')
    expect(others?.getAttribute('aria-expanded')).toBe('false')
  })

  it('draws no Projects section when there is no other project', async () => {
    const { container } = await renderSection(vi.fn(), [])

    expect(container.querySelector('[data-team-sidebar-section="projects"]')).toBeNull()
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
})
