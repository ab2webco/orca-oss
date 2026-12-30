// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorktreeCardController } from './use-worktree-card-controller'
import type { WorktreeCardPresentation } from './worktree-card-presentation'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
vi.mock('./worktree-card-parent-content', () => ({
  WorktreeCardParentContent: () => <div data-classic-card-content="" />
}))
const appState: {
  worktreeCardProperties: string[]
  agentStatusByPaneKey: ReadonlyMap<string, { stateStartedAt: number }>
  runtimeEnvironments: { id: string; name: string }[]
} = {
  worktreeCardProperties: ['pr'],
  agentStatusByPaneKey: agentStatusesFrom({}),
  runtimeEnvironments: [{ id: 'env-m1', name: 'm1 box' }]
}
vi.mock('@/store', () => ({
  useAppStore: (selector: (state: typeof appState) => unknown) => selector(appState)
}))

const { WorktreeCardRowContent, WorktreeCardTeamChildren } =
  await import('./worktree-card-row-content')
const { TooltipProvider } = await import('@/components/ui/tooltip')
const { useSidebarTeamRosterStore, useSidebarTeamCard } = await import('./sidebar-team-roster')
const { useTeamSidebarStore } = await import('@/components/team-sidebar/team-sidebar-store')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  useSidebarTeamRosterStore.setState({ model: null, target: null, look: 'game' })
  appState.agentStatusByPaneKey = agentStatusesFrom({})
})

function cardOf(
  worktreeId: string,
  extra: Partial<WorktreeCardController> = {}
): WorktreeCardController {
  return {
    worktree: { id: worktreeId },
    newCardStyle: false,
    lineageChildren: null,
    lineageCollapsed: false,
    showLineageChildChip: false,
    workspacePorts: [],
    ...extra
  } as unknown as WorktreeCardController
}

// Mirrors WorktreeCardSurface: the row and its child flag come from useSidebarTeamCard, and a
// team card's members follow its row.
function TeamCardContent({ card }: { card: WorktreeCardController }): React.JSX.Element {
  const team = useSidebarTeamCard(card.worktree.id)
  return (
    <>
      <WorktreeCardRowContent
        card={card}
        row={team.row}
        child={team.child}
        presentation={{} as WorktreeCardPresentation}
      />
      {team.row ? <WorktreeCardTeamChildren card={card} /> : null}
    </>
  )
}

function contentOf(card: WorktreeCardController): React.JSX.Element {
  return <TeamCardContent card={card} />
}

async function render(card: WorktreeCardController): Promise<HTMLElement> {
  const host = document.createElement('div')
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(<TooltipProvider>{contentOf(card)}</TooltipProvider>))
  return host
}

const lead = {
  paneKey: 'p-lead',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-main',
  host: { kind: 'local' as const },
  name: 'Castle',
  agentType: 'claude',
  status: 'working' as const,
  condition: 'working' as const,
  since: null,
  liveAction: null,
  model: null,
  account: null,
  characterKey: null,
  branch: 'main',
  ownerAsk: null
}

describe('WorktreeCardRowContent', () => {
  it('keeps the classic card for a worktree outside the team', async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    const host = await render(cardOf('wt-other'))

    expect(host.querySelector('[data-classic-card-content]')).not.toBeNull()
    expect(host.querySelector('[data-sidebar-team-row]')).toBeNull()
  })

  it("draws V30's lead row for the lead's worktree, with its members folded into a count", async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    const host = await render(cardOf('wt-main', { lineageChildren: <div data-member-child="" /> }))

    expect(host.querySelector('[data-sidebar-team-row="lead"]')).not.toBeNull()
    expect(host.querySelector('[data-classic-card-content]')).toBeNull()
    // Why a count: the Team view is the roster's one home (ORCA-1652); Workspaces points at it.
    expect(host.querySelector('[data-member-child]')).toBeNull()
    expect(host.querySelector('[data-sidebar-team-count]')!.textContent).toContain('1 member')
  })

  it('draws no show-children control, since the members fold into the count', async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    const collapsed = await render(
      cardOf('wt-main', {
        showLineageChildChip: true,
        lineageCollapsed: true,
        lineageChildren: <div data-member-child="" />
      })
    )
    expect(collapsed.querySelector('[aria-expanded]')).toBeNull()
  })

  it("gives the lead its own pane's age when game.state sends no stateSince", async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    appState.agentStatusByPaneKey = agentStatusesFrom({
      'p-lead': { stateStartedAt: Date.now() - 2 * 3_600_000 }
    })
    const host = await render(cardOf('wt-main'))

    expect(host.querySelector('[data-team-row-part="age"]')!.textContent).toBe('2 h')
  })

  it('opens the Team view from the count, with the members listed there', async () => {
    const squire = {
      ...lead,
      paneKey: 'p-m',
      worktreeId: 'wt-m',
      name: 'Squire',
      ticket: { identifier: 'ORCA-1', title: null, url: null, statusGroup: null },
      flowPhase: null,
      summary: null,
      pr: null,
      needsYou: false,
      limitResetsAt: null,
      found: false
    }
    useSidebarTeamRosterStore.setState({ model: { lead, members: [squire] } })
    useTeamSidebarStore.setState({ view: 'workspaces' })
    const host = await render(
      cardOf('wt-main', {
        lineageChildren: [
          <div key="a" data-worktree-id="wt-m" />,
          <div key="b" data-worktree-id="wt-n" />
        ]
      })
    )

    const count = host.querySelector<HTMLButtonElement>('[data-sidebar-team-count]')!
    expect(count.textContent).toContain('2 members')
    expect(host.querySelector('[data-sidebar-team-row="member"]')).toBeNull()
    await act(async () => count.click())
    expect(useTeamSidebarStore.getState().view).toBe('team')
  })
})

// ORCA-1833 (review C1): the roster is kept while the open project has no team, whose read names no host.
describe("a kept paired roster's rows", () => {
  it('name the host the roster was read from, not this machine', async () => {
    const member = { ...lead, paneKey: 'p-m', worktreeId: 'wt-m', name: 'Squire', ticket: null }
    useSidebarTeamRosterStore.setState({
      model: { lead, members: [member] } as never,
      target: { kind: 'environment', environmentId: 'env-m1' }
    })
    const host = await render(cardOf('wt-m'))

    expect(host.querySelector('[data-team-row-part="extra"]')?.textContent).toBe('m1 box')
  })
})
