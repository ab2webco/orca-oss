// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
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
// Why a stub: the members' own rows are TeamSidebarAgents'; here only which team nests matters.
vi.mock('@/components/team-sidebar/team-lead-members', () => ({
  WorktreeCardTeamMembers: ({ team }: { team: { members: { paneKey: string }[] } }) => (
    <div data-sidebar-team-members={team.members.map((one) => one.paneKey).join(',')} />
  )
}))
// Why a painter: without one the lead's avatar is its initial, which its status mark covers.
vi.mock('@/components/team-scene/use-team-scene-painter', () => ({
  useTeamScenePainter: () => ({ painter: { portrait: () => undefined } })
}))
vi.mock('@/components/team-scene/use-team-scene-style', () => ({
  useTeamSceneStyle: () => 'pixel'
}))
const openedHomes: unknown[] = []
vi.mock('@/components/team-sidebar/team-sidebar-follow', () => ({
  openTeamSidebarHome: (selection: unknown) => openedHomes.push(selection)
}))
const appState: {
  worktreeCardProperties: string[]
  agentStatusByPaneKey: ReadonlyMap<string, { stateStartedAt: number }>
} = { worktreeCardProperties: ['pr'], agentStatusByPaneKey: agentStatusesFrom({}) }
vi.mock('@/store', () => ({
  useAppStore: (selector: (state: typeof appState) => unknown) => selector(appState)
}))

const { WorktreeCardRowContent, WorktreeCardTeamChildren } =
  await import('./worktree-card-row-content')
const { TooltipProvider } = await import('@/components/ui/tooltip')
const { useSidebarTeamRosterStore, useSidebarTeamCard } = await import('./sidebar-team-roster')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  useSidebarTeamRosterStore.setState({ model: null, look: 'game', team: null })
  appState.agentStatusByPaneKey = agentStatusesFrom({})
  openedHomes.length = 0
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

const teamOf = (members: (typeof squire)[], leadWorktreeId = lead.worktreeId): TeamPanelGameModel =>
  ({
    kind: 'team',
    lead: { ...lead, worktreeId: leadWorktreeId },
    members,
    scene: {}
  }) as unknown as TeamPanelGameModel

describe('WorktreeCardRowContent', () => {
  it('keeps the classic card for a worktree outside the team', async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    const host = await render(cardOf('wt-other'))

    expect(host.querySelector('[data-classic-card-content]')).not.toBeNull()
    expect(host.querySelector('[data-sidebar-team-row]')).toBeNull()
  })

  it("draws V30's lead row for the lead's worktree, with every member nested from the roster", async () => {
    const knight = { ...squire, paneKey: 'p-k', worktreeId: 'wt-on-m1', name: 'Knight' }
    useSidebarTeamRosterStore.setState({
      model: { lead, members: [squire, knight] },
      team: teamOf([squire, knight])
    })
    // Only the local member has a worktree card here; the one on a paired host has none.
    const host = await render(cardOf('wt-main', { lineageChildren: <div data-member-child="" /> }))

    expect(host.querySelector('[data-sidebar-team-row="lead"]')).not.toBeNull()
    // The card's lead row is the team's lead row, so it carries the Team view's agent mark.
    expect(host.querySelector('[data-team-sidebar-agent="p-lead"]')).not.toBeNull()
    expect(host.querySelector('[data-classic-card-content]')).toBeNull()
    // Why the roster: the one list holds the whole team in its lead's card (ORCA-1783).
    expect(host.querySelector('[data-member-child]')).toBeNull()
    expect(
      host.querySelector('[data-sidebar-team-members]')!.getAttribute('data-sidebar-team-members')
    ).toBe('p-m,p-k')
  })

  it('draws no show-children control, since the members nest from the roster', async () => {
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

  // Why: with no Team view, the lead's row in its card is the one place that opens its Home (ORCA-1783).
  it("opens the lead's Home on a plain click of its row, and leaves Cmd-click to card selection", async () => {
    useSidebarTeamRosterStore.setState({ model: { lead, members: [] } })
    const host = await render(cardOf('wt-main'))
    const row = host.querySelector('[data-sidebar-team-row="lead"]')!

    await act(async () => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
    })
    expect(openedHomes).toEqual([])
    await act(async () => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(openedHomes).toEqual([{ kind: 'lead', paneKey: 'p-lead', worktreeId: 'wt-main' }])
  })

  it("draws the lead's face in its card row, with the painter its members' rows use", async () => {
    useSidebarTeamRosterStore.setState({
      model: { lead, members: [squire] },
      look: 'game',
      team: teamOf([squire])
    })
    const host = await render(cardOf('wt-main'))
    const avatar = host.querySelector('[data-sidebar-team-row="lead"] [data-agent-avatar]')!

    expect(avatar.querySelector('canvas')).not.toBeNull()
  })

  it("nests no team in a lead card while the roster's team is another lead's", async () => {
    // The roster keeps the last read team, so after a project switch it can name another lead.
    useSidebarTeamRosterStore.setState({
      model: { lead, members: [squire] },
      team: teamOf([squire], 'wt-elsewhere')
    })
    const host = await render(cardOf('wt-main'))

    expect(host.querySelector('[data-sidebar-team-row="lead"]')).not.toBeNull()
    expect(host.querySelector('[data-sidebar-team-members]')).toBeNull()
  })
})
