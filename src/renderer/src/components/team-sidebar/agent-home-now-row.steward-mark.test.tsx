// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { AgentHomeNowRow } = await import('./agent-home-now-row')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

const card = (at: number): TeamMemberCard =>
  ({
    paneKey: 'tab-1487:leaf',
    terminalHandle: 'term-1487',
    worktreeId: 'wt-1487',
    host: { kind: 'local' },
    name: 'Ginebra',
    status: 'working',
    condition: 'working',
    since: null,
    liveAction: null,
    ticket: { identifier: 'ORCA-1487', title: null, url: null, statusGroup: null },
    pr: null,
    needsYou: false,
    ask: null,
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

async function render(member: TeamMemberCard, now: number): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(<AgentHomeNowRow card={member} doing={{ text: '', asks: false }} now={now} />)
  )
  return container
}

// ORCA-1692: the lead Home's member row names the steward's last move for five minutes.
describe('the steward mark on a lead Home member row', () => {
  it('shows the arrow and who moved it for a recent raise, and nothing once it is old', async () => {
    const recent = await render(card(1_000), 60_000)
    expect(recent.querySelector('[data-team-steward-mark]')?.textContent).toBe('↑ Steward')
    const old = await render(card(1_000), 1_000 + 5 * 60_000)
    expect(old.querySelector('[data-team-steward-mark]')).toBeNull()
  })
})
