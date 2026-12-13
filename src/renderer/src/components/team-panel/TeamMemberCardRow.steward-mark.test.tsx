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

async function render(card: TeamMemberCard, now = 0) {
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
        now={now}
        onOpenTasks={vi.fn()}
      />
    )
  )
  return container.querySelector('[data-team-card="member"]') as HTMLElement
}

// ORCA-1692: the row names the steward's last move for five minutes, then just the model.
describe('the steward mark on a member row', () => {
  const steward = (at: number) =>
    ({
      ...member('idle'),
      model: { label: 'Opus 5.5', effort: 'high', source: 'steward' },
      steward: {
        phase: null,
        plan: 'none',
        steps: [
          {
            at,
            moment: 'edit',
            from: 'Opus 5.5 · medium',
            to: 'Opus 5.5 · high',
            applied: true,
            lift: 'raise'
          }
        ]
      }
    }) as unknown as TeamMemberCard

  it('shows the arrow and who moved it for a recent raise, and nothing once it is old', async () => {
    const recent = await render(steward(1_000), 60_000)
    expect(recent.querySelector('[data-team-steward-mark]')?.textContent).toBe('↑ Steward')
    const old = await render(steward(1_000), 1_000 + 5 * 60_000)
    expect(old.querySelector('[data-team-steward-mark]')).toBeNull()
  })
})
