// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
const openTeamSession = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./team-session-open', () => ({ openTeamSession }))

const { TeamTabContent } = await import('./TeamTabContent')
const { useTeamSidebarStore } = await import('@/components/team-sidebar/team-sidebar-store')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
  openTeamSession.mockClear()
  useTeamSidebarStore.setState({ selection: null })
})

const lead = {
  paneKey: 'tab-lead:leaf',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-main',
  host: { kind: 'local' },
  name: 'Castle',
  status: 'working',
  condition: 'idle',
  since: null,
  liveAction: null,
  model: { label: 'Opus 5.5', effort: 'high', source: 'session' },
  branch: 'fabolivark/orca-1300',
  ownerAsk: { ticket: 'ORCA-1044' },
  waitingOn: 2
} as unknown as TeamLeadCard

const knight = {
  paneKey: 'tab-7:leaf',
  terminalHandle: 'term-7',
  worktreeId: 'wt-7',
  host: { kind: 'local' },
  name: 'Knight',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: null,
  model: null,
  ticket: { identifier: 'ORCA-1044', title: null, url: null, statusGroup: null },
  pr: null,
  needsYou: false
} as unknown as TeamMemberCard

async function render(): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const model = { kind: 'team', lead, advisor: null, members: [knight], xp: null, stopped: null }
  await act(async () => {
    root.render(
      <TeamTabContent
        model={model as unknown as TeamPanelGameModel}
        look="plain"
        selectTab={vi.fn()}
        now={0}
        onOpenTasks={vi.fn()}
      />
    )
  })
  return container
}

const memberToggle = (container: HTMLElement): Element | null =>
  container.querySelector('[data-team-card="member"] button[aria-expanded]')

describe('the Team sidebar selection expands its member card (ORCA-1652)', () => {
  it('opens the selected member card expanded', async () => {
    useTeamSidebarStore.setState({
      selection: { kind: 'member', paneKey: knight.paneKey, worktreeId: 'wt-7' }
    })
    const container = await render()
    expect(memberToggle(container)?.getAttribute('aria-expanded')).toBe('true')
  })

  it('expands the card when the selection moves to it while the panel is open', async () => {
    const container = await render()
    expect(memberToggle(container)?.getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      useTeamSidebarStore.setState({
        selection: { kind: 'member', paneKey: knight.paneKey, worktreeId: 'wt-7' }
      })
    })
    expect(memberToggle(container)?.getAttribute('aria-expanded')).toBe('true')
  })

  it('leaves every card folded with no selection', async () => {
    const container = await render()
    expect(memberToggle(container)?.getAttribute('aria-expanded')).toBe('false')
  })
})
