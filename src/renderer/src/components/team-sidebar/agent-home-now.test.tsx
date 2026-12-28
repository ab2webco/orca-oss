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
vi.mock('@/store', () => ({ useAppStore: () => () => {} }))

const { AgentHomeNow } = await import('./agent-home-now')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

const paused = (ticket: string): TeamMemberCard =>
  ({
    paneKey: `tab:${ticket}`,
    name: 'Merlin',
    status: 'idle',
    condition: 'paused',
    ticket: { identifier: ticket, title: null, url: null, statusGroup: null }
  }) as unknown as TeamMemberCard

async function render(members: TeamMemberCard[]): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(<AgentHomeNow leadKey="tab:lead" members={members} now={0} />))
  return container
}

// ORCA-1652: Team now lists working members only; a team whose members all rest is not empty.
describe("the lead Home's Team now", () => {
  it('offers a first ticket only to a team with no members', async () => {
    const empty = await render([])
    expect(empty.textContent).toContain('No agents yet')
    expect(empty.textContent).toContain('Start from a ticket')
  })

  it('says how many members rest, without the first-ticket offer, when none is working', async () => {
    const resting = await render([paused('E2E-811'), paused('E2E-812')])
    expect(resting.textContent).not.toContain('No agents yet')
    expect(resting.textContent).not.toContain('Start from a ticket')
    expect(resting.textContent).toContain('No one is working now; 2 members are paused or waiting')
  })
})
