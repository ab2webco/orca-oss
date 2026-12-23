// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
const NOW = 1_000_000_000_000
vi.mock('@/components/dashboard/useNow', () => ({ useNow: () => NOW }))
const appState = {
  repos: [
    { id: 'oss-here', connectionId: null },
    { id: 'oss-m1', connectionId: null, executionHostId: 'runtime:m1' },
    { id: 'tambora-here', connectionId: null }
  ]
}
vi.mock('@/store', () => ({
  useAppStore: (selector: (state: typeof appState) => unknown) => selector(appState)
}))
vi.mock('../../../../shared/execution-host', async (original) => ({
  ...(await original<object>()),
  getRepoExecutionHostId: (repo: { executionHostId?: string }) => repo.executionHostId ?? 'local'
}))
vi.mock('@/components/team-sidebar/use-team-sidebar-leads', () => ({
  useTeamSidebarLeads: () => []
}))
const project = (name: string, repos: [string, string][], hasLead: boolean) => ({
  key: name,
  repoId: repos[0][0],
  repoIds: repos.map(([id]) => id),
  name,
  workspaceCount: repos.length,
  latestWorktreeId: null,
  hosts: [...new Set(repos.map(([, host]) => host))].map((hostId) => ({
    hostId,
    label: hostId === 'local' ? 'Mac mini' : 'm1',
    count: 1
  })),
  worktrees: repos.map(([id, hostId]) => ({ id: `${id}-wt`, hostId })),
  lastActivityAt: NOW - 1_000,
  working: 0,
  needsYou: 0,
  hasLead,
  leads: [],
  unseen: { working: 0, waiting: 0 }
})
const ROWS = [
  project(
    'orca-oss',
    [
      ['oss-here', 'local'],
      ['oss-m1', 'runtime:m1']
    ],
    true
  ),
  project('tambora', [['tambora-here', 'local']], false)
]
vi.mock('@/components/team-sidebar/use-team-sidebar-projects', () => ({
  useTeamSidebarProjectRows: () => ({ rows: ROWS, live: { byWorktree: new Map() } })
}))

const { SidebarListFilters } = await import('./sidebar-list-filters')
const { TooltipProvider } = await import('@/components/ui/tooltip')
const { useSidebarListScopeStore } = await import('./sidebar-list-scope-store')
const { useTeamSidebarProjectPrefsStore } =
  await import('@/components/team-sidebar/team-sidebar-project-prefs-store')

const roots: ReturnType<typeof createRoot>[] = []
beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = {
    ui: { get: vi.fn(async () => ({})), set: vi.fn() }
  }
  useTeamSidebarProjectPrefsStore.setState({
    prefs: { chip: 'all', hostId: null, pinned: [], othersOpen: false },
    read: 'read'
  })
  useSidebarListScopeStore.setState({ repoIds: null, query: '' })
})
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

async function render(): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <SidebarListFilters />
      </TooltipProvider>
    )
  )
  return host
}

const chips = (host: HTMLElement): string[] =>
  [...host.querySelectorAll('[data-team-sidebar-project-chip]')].map((one) => one.textContent!)
const field = (host: HTMLElement): HTMLInputElement | null =>
  host.querySelector<HTMLInputElement>('[data-sidebar-list-search]')

async function type(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('SidebarListFilters', () => {
  it('puts search and host as icons on the chips row, with nothing narrowed yet', async () => {
    const host = await render()
    const row = host.querySelector('[data-sidebar-list-filters]')!

    expect(chips(host)).toEqual(['All', 'Active', 'With lead', 'Recent'])
    expect(field(host)).toBeNull()
    expect(row.querySelector('[data-sidebar-list-search-open]')).not.toBeNull()
    expect(row.querySelector('[data-team-sidebar-host-filter="all"]')).not.toBeNull()
    expect(useSidebarListScopeStore.getState().repoIds).toBeNull()
  })

  it('opens the search in place of the chips and narrows the list as the person types', async () => {
    const host = await render()
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[data-sidebar-list-search-open]')!.click()
    )

    expect(field(host)).not.toBeNull()
    expect(document.activeElement).toBe(field(host))
    expect(chips(host)).toEqual([])
    await type(field(host)!, 'tamb')
    expect(useSidebarListScopeStore.getState().repoIds).toEqual(['tambora-here'])
  })

  it('folds the search back into its icon on Esc, clearing it', async () => {
    const host = await render()
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[data-sidebar-list-search-open]')!.click()
    )
    await type(field(host)!, 'oss')
    await act(async () =>
      field(host)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    )

    expect(field(host)).toBeNull()
    expect(chips(host)).toHaveLength(4)
    expect(useSidebarListScopeStore.getState()).toMatchObject({ query: '', repoIds: null })
  })

  it('folds an empty search on blur, and keeps one with text open', async () => {
    const host = await render()
    const open = async (): Promise<void> =>
      act(async () =>
        host.querySelector<HTMLButtonElement>('[data-sidebar-list-search-open]')!.click()
      )
    await open()
    await type(field(host)!, 'oss')
    await act(async () => field(host)!.blur())
    expect(field(host)).not.toBeNull()

    await type(field(host)!, '')
    await act(async () => {
      field(host)!.focus()
      field(host)!.blur()
    })
    expect(field(host)).toBeNull()
  })

  it("names the chosen host whole on its chip and keeps only that host's repos", async () => {
    useTeamSidebarProjectPrefsStore.setState({
      prefs: { chip: 'all', hostId: 'runtime:m1', pinned: [], othersOpen: false },
      read: 'read'
    })
    const host = await render()

    expect(host.querySelector('[data-team-sidebar-host-filter="runtime:m1"]')).not.toBeNull()
    expect(host.querySelector('[data-team-sidebar-host-chip]')!.textContent).toBe('m1')
    expect(useSidebarListScopeStore.getState().repoIds).toEqual(['oss-m1'])
  })

  it('narrows the list to the chosen chip', async () => {
    const host = await render()
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[data-team-sidebar-project-chip="lead"]')!.click()
    )

    expect(useTeamSidebarProjectPrefsStore.getState().prefs.chip).toBe('lead')
    expect(useSidebarListScopeStore.getState().repoIds).toEqual(['oss-here', 'oss-m1'])
  })
})
