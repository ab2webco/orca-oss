// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  TeamCondition,
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
const send = vi.hoisted(() => vi.fn(async () => true))
const lead = vi.hoisted(() => ({ send: send as typeof send | null }))
vi.mock('./use-team-lead-prompt', () => ({ useTeamLeadPrompt: () => lead.send }))

const { TeamTabContent } = await import('./TeamTabContent')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  send.mockClear()
  lead.send = send
})

const leadCard = {
  paneKey: 'tab-lead:leaf',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-main',
  host: { kind: 'local' },
  name: 'Castle',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: null,
  model: null
} as unknown as TeamLeadCard

const member = (
  condition: TeamCondition,
  identifier: string | null = 'ORCA-1487'
): TeamMemberCard =>
  ({
    paneKey: 'tab-1487:leaf',
    terminalHandle: 'term-1487',
    worktreeId: 'wt-1487',
    host: { kind: 'local' },
    name: 'Ginebra',
    status: 'risk',
    condition,
    since: null,
    liveAction: null,
    model: null,
    ticket: identifier ? { identifier, title: null, url: null, statusGroup: null } : null,
    pr: null,
    needsYou: condition === 'loggedOut',
    ask: null
  }) as unknown as TeamMemberCard

async function render(card: TeamMemberCard) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const model = {
    kind: 'team',
    lead: leadCard,
    advisor: null,
    members: [card],
    xp: null,
    stopped: null
  }
  await act(async () =>
    root.render(
      <TeamTabContent
        model={model as unknown as TeamPanelGameModel}
        look="plain"
        selectTab={vi.fn()}
        now={0}
        onOpenTasks={vi.fn()}
      />
    )
  )
  return container.querySelector('[data-team-card="member"]') as HTMLElement
}

// Why (ORCA-1487): a member its account stopped had no action on its card, only a CLI verb.
describe('a member card its account stopped', () => {
  it('offers Move, which has the lead move this member by its ticket', async () => {
    const card = await render(member('limited'))

    const move = card.querySelector('[data-team-move]') as HTMLButtonElement
    expect(move.textContent).toBe('Move to another account')
    await act(async () => move.click())
    expect(send).toHaveBeenCalledWith(
      'move:ORCA-1487',
      'Move the member ORCA-1487 off its stopped account with `orca game move ORCA-1487` and tell me only the result.',
      'Move to another account: ORCA-1487'
    )
  })

  it('offers Move to a logged-out member too, and keeps it when the card is open', async () => {
    const card = await render(member('loggedOut'))

    await act(async () =>
      (card.querySelector('button[aria-expanded]') as HTMLButtonElement).click()
    )
    expect(card.querySelectorAll('[data-team-move]')).toHaveLength(1)
    expect(card.querySelector('[data-team-card-detail] [data-team-move]')).not.toBeNull()
  })

  it('offers no Move to a member that is not stopped, has no ticket, or has no lead to run it', async () => {
    expect((await render(member('idle'))).querySelector('[data-team-move]')).toBeNull()
    expect((await render(member('limited', null))).querySelector('[data-team-move]')).toBeNull()
    lead.send = null
    expect((await render(member('limited'))).querySelector('[data-team-move]')).toBeNull()
  })
})
