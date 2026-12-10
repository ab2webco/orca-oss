import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import { button, NOW } from '../team-drawer/team-sheet-render-fixtures'
import { HostTeamMembers } from './HostTeamMembers'

const row = (key: string, host: string | null, over: Partial<TeamMemberRow> = {}) =>
  ({
    key,
    name: key,
    ticket: null,
    title: null,
    state: 'working',
    needsYou: false,
    host,
    agent: 'claude',
    model: null,
    pr: null,
    ticketStatus: null,
    live: null,
    since: null,
    phase: null,
    summary: null,
    terminal: host ? null : { worktreeId: 'w::/a', tabId: `tab-${key}`, terminal: `term-${key}` },
    account: null,
    limit: null,
    hold: null,
    ...over
  }) as TeamMemberRow

describe('HostTeamMembers', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenTerminal = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    onOpenTerminal.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('heads each machine with its count and says when one is offline', () => {
    act(() =>
      root.render(
        <HostTeamMembers
          groups={[
            { host: null, members: [row('Juno', null)], offline: null },
            { host: 'build', members: [row('Sol', 'build')], offline: { lastSeenAt: null } }
          ]}
          hostName="m1"
          now={NOW}
          locale="en"
          onAnswer={vi.fn()}
          onOpenLink={vi.fn()}
          onOpenTerminal={onOpenTerminal}
        />
      )
    )
    const shown = container.textContent ?? ''

    expect(shown).toContain('m1 · 1')
    expect(shown).toContain('build · 1')
    expect(shown).toContain(' · Offline')
  })

  it("opens a member's terminal in one tap, and offers none for a member on another machine", () => {
    act(() =>
      root.render(
        <HostTeamMembers
          groups={[
            { host: null, members: [row('Juno', null)], offline: null },
            { host: 'imac', members: [row('Alex', 'imac')], offline: null }
          ]}
          hostName="m1"
          now={NOW}
          locale="en"
          onAnswer={vi.fn()}
          onOpenLink={vi.fn()}
          onOpenTerminal={onOpenTerminal}
        />
      )
    )

    act(() => button('Open terminal, Juno').click())
    expect(onOpenTerminal).toHaveBeenCalledWith({
      worktreeId: 'w::/a',
      tabId: 'tab-Juno',
      terminal: 'term-Juno'
    })
    expect(document.body.querySelector('[aria-label="Open terminal, Alex"]')).toBeNull()
  })

  it('expands a row on a tap instead of opening it, and shows its machine on every row', () => {
    const juno = row('Juno', null, {
      model: 'opus',
      summary: 'Tests green, opening the PR',
      account: { email: 'dev@example.com', usedPercent: 40, weeklyPercent: 10 }
    })
    act(() =>
      root.render(
        <HostTeamMembers
          groups={[{ host: null, members: [juno], offline: null }]}
          hostName="m1"
          now={NOW}
          locale="en"
          onAnswer={vi.fn()}
          onOpenLink={vi.fn()}
          onOpenTerminal={onOpenTerminal}
        />
      )
    )
    const card = () => container.textContent ?? ''

    expect(card()).toContain('m1')
    expect(card()).not.toContain('dev@example.com')
    expect(card()).not.toContain('Tests green')
    act(() => button('Juno, Working').click())
    expect(onOpenTerminal).not.toHaveBeenCalled()
    expect(card()).toContain('dev@example.com')
    expect(card()).toContain('Tests green, opening the PR')
    expect(card()).toContain('opus')
  })
})
