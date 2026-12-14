// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSteward } from '../../../../shared/team-panel-steward'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { AgentHomeLeadDetail } = await import('./agent-home-lead-detail')

const NOW = 1_000_000_000
const STEWARD: TeamSteward = {
  phase: 'implement',
  plan: 'following',
  steps: [
    {
      at: NOW,
      moment: 'edit',
      from: 'Sonnet 5.5 · medium',
      to: 'Opus 5.5 · high',
      applied: true,
      lift: 'raise'
    }
  ]
}

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

async function render(
  lead: Parameters<typeof AgentHomeLeadDetail>[0]['lead']
): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(<AgentHomeLeadDetail lead={lead} now={NOW} />)
  })
  return container
}

describe('AgentHomeLeadDetail', () => {
  it("lists the lead's own subagents and folds the steward into one line under its header", async () => {
    const container = await render({
      paneKey: 'tab-1:lead',
      subagents: [
        {
          id: 'a1',
          agentType: 'Explore',
          description: 'Map the sidebar',
          state: 'working',
          startedAt: NOW - 60_000
        }
      ],
      steward: STEWARD
    })

    expect(
      container.querySelectorAll('[data-agent-home-lead-helpers] [data-team-subagent]')
    ).toHaveLength(1)
    // Folded by default: one line, the log one click away (owner, ORCA-1652).
    const fold = container.querySelector('[data-agent-home-lead-detail] [data-team-steward-fold]')
    expect(fold?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-team-steward-step]')).toHaveLength(0)
    await act(async () => (fold as HTMLButtonElement).click())
    expect(container.querySelectorAll('[data-team-steward-step]')).toHaveLength(1)
  })

  it('draws nothing for a lead with no subagents and no steward', async () => {
    const container = await render({ paneKey: 'tab-1:lead', subagents: [] })

    expect(container.querySelector('[data-team-subagent]')).toBeNull()
    expect(container.querySelector('[data-agent-home-lead-detail]')).toBeNull()
  })
})
