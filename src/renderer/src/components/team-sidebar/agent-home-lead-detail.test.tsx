// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { AgentHomeLeadDetail } = await import('./agent-home-lead-detail')

const NOW = 1_000_000_000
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
  it("lists the lead's own subagents", async () => {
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
      ]
    })

    expect(
      container.querySelectorAll('[data-agent-home-lead-helpers] [data-team-subagent]')
    ).toHaveLength(1)
  })

  it('draws nothing for a lead with no subagents', async () => {
    const container = await render({ paneKey: 'tab-1:lead', subagents: [] })

    expect(container.querySelector('[data-team-subagent]')).toBeNull()
    const wrapper = container.querySelector('[data-agent-home-lead-helpers]')
    expect(wrapper?.childElementCount).toBe(0)
    // Why: empty, the wrapper is display none, so it takes no space or padding in the Home.
    expect(wrapper?.className).toContain('empty:hidden')
  })
})
