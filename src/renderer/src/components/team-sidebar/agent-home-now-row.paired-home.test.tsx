// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
const activate = vi.fn()
vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: (...args: unknown[]) => activate(...args)
}))

const { useAppStore } = await import('@/store')
const { AgentHomeNowRow } = await import('./agent-home-now-row')
const { isRemoteMemberWorktreeActive } = await import('../team-panel/team-member-tab-match')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  activate.mockReset()
})

// Bramble, working on m1: its worktree carries m1's own repo id.
const M1 = 'runtime:env-m1'
const bramble = {
  paneKey: 'remote:ctx_1757',
  terminalHandle: 'term_on_m1',
  worktreeId: 'repo-m1::/Users/me/orca-1757',
  host: { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: true },
  name: 'Bramble',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: null,
  ticket: { identifier: 'ORCA-1757', title: null, url: null, statusGroup: null },
  pr: null,
  needsYou: false,
  ask: null,
  model: null,
  steward: null
} as unknown as TeamMemberCard

async function render(member: TeamMemberCard): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <AgentHomeNowRow card={member} doing={{ text: '', asks: false }} now={0} />
      </TooltipProvider>
    )
  )
  return container
}

// ORCA-1759: Home on a paired host's member opened its worktree as local, and the Team panel left the team.
describe("Home on a lead Home's member that runs on a paired host", () => {
  it('opens its worktree on its own host, where the Team panel still shows its lead', async () => {
    const row = await render(bramble)
    await act(async () => row.querySelector<HTMLElement>('[data-agent-home-row-toggle]')!.click())
    const real = useAppStore.getState()
    // This window holds m1's worktree under m1's host, and shows the lead's local workspace.
    vi.spyOn(useAppStore, 'getState').mockReturnValue({
      ...real,
      activeWorktreeId: 'repo-lead::/lead',
      activeWorkspaceExecutionHostId: null,
      getKnownWorktreeById: (id: string, host?: string) =>
        id === bramble.worktreeId && (host === undefined || host === M1)
          ? ({ id } as never)
          : undefined,
      setRightSidebarTab: vi.fn(),
      setRightSidebarOpen: vi.fn()
    })

    await act(async () => row.querySelector<HTMLElement>('[data-agent-home-open-home]')!.click())

    expect(activate).toHaveBeenCalledWith(bramble.worktreeId, {
      revealInSidebar: false,
      executionHostId: M1
    })
    const [worktreeId, options] = activate.mock.calls[0] as [string, { executionHostId?: string }]
    const opened = {
      ...real,
      activeWorktreeId: worktreeId,
      activeWorkspaceExecutionHostId: options.executionHostId ?? null
    }
    expect(isRemoteMemberWorktreeActive([bramble], opened)).toBe(true)
  })

  it('does not open it as local when this window does not hold it on its host', async () => {
    const row = await render(bramble)
    await act(async () => row.querySelector<HTMLElement>('[data-agent-home-row-toggle]')!.click())
    const real = useAppStore.getState()
    vi.spyOn(useAppStore, 'getState').mockReturnValue({
      ...real,
      activeWorktreeId: 'repo-lead::/lead',
      activeWorkspaceExecutionHostId: null,
      getKnownWorktreeById: (id: string, host?: string) =>
        id === bramble.worktreeId && host === undefined ? ({ id } as never) : undefined,
      setRightSidebarTab: vi.fn(),
      setRightSidebarOpen: vi.fn()
    })

    await act(async () => row.querySelector<HTMLElement>('[data-agent-home-open-home]')!.click())

    expect(activate).not.toHaveBeenCalled()
  })
})
