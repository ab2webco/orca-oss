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

const PAIRED = new Map([['fp-imac', { id: 'host-imac', name: 'iMac' }]])

const remoteRow = (key: string, host: string, peerFingerprint: string, worktreeId: string | null) =>
  row(key, host, { remoteTerminal: { peerFingerprint, handle: `term-${key}`, worktreeId } })

describe('HostTeamMembers', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenTerminal = vi.fn()
  const onOpenPaired = vi.fn()
  const onPair = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    onOpenTerminal.mockClear()
    onOpenPaired.mockClear()
    onPair.mockClear()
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
          pairedHosts={PAIRED}
          onOpenPaired={onOpenPaired}
          onPair={onPair}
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
          pairedHosts={PAIRED}
          onOpenPaired={onOpenPaired}
          onPair={onPair}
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

  it('expands a row on a tap instead of opening it, and names its machine once, in the group header', () => {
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
          pairedHosts={PAIRED}
          onOpenPaired={onOpenPaired}
          onPair={onPair}
        />
      )
    )
    const card = () => container.textContent ?? ''

    expect(card().split('m1').length - 1).toBe(1)
    expect(card()).not.toContain('dev@example.com')
    expect(card()).not.toContain('Tests green')
    act(() => button('Juno, Working').click())
    expect(onOpenTerminal).not.toHaveBeenCalled()
    expect(card()).toContain('dev@example.com')
    expect(card()).toContain('Tests green, opening the PR')
    expect(card()).toContain('opus')
  })

  it("opens a paired host's member through that host, and offers Pair for an unpaired one", () => {
    act(() =>
      root.render(
        <HostTeamMembers
          groups={[
            {
              host: 'iMac',
              members: [remoteRow('Ivo', 'iMac', 'fp-imac', 'w::/imac')],
              offline: null
            },
            {
              host: 'koombea',
              members: [remoteRow('Sol', 'koombea', 'fp-other', 'w::/k')],
              offline: null
            },
            { host: 'veteran', members: [row('Old', 'veteran')], offline: null }
          ]}
          hostName="m1"
          now={NOW}
          locale="en"
          onAnswer={vi.fn()}
          onOpenLink={vi.fn()}
          onOpenTerminal={onOpenTerminal}
          pairedHosts={PAIRED}
          onOpenPaired={onOpenPaired}
          onPair={onPair}
        />
      )
    )

    act(() => button('Open terminal, Ivo').click())
    expect(onOpenPaired).toHaveBeenCalledWith('host-imac', {
      handle: 'term-Ivo',
      worktreeId: 'w::/imac'
    })
    expect(onOpenTerminal).not.toHaveBeenCalled()
    expect(document.body.querySelector('[aria-label="Open terminal, Sol"]')).toBeNull()
    act(() => button('Pair, Sol').click())
    expect(onPair).toHaveBeenCalledWith('koombea')
    expect(container.textContent).toContain('koombea')
    // Why: an older desktop names no fingerprint, so the phone cannot say pairing would help.
    expect(document.body.querySelector('[aria-label="Pair, Old"]')).toBeNull()
    expect(document.body.querySelector('[aria-label="Open terminal, Old"]')).toBeNull()
  })

  it("answers a waiting member's question in place: its row and its Answer button point there, never the Inbox", () => {
    const onAnswer = vi.fn()
    const nova = row('Nova', null, {
      ticket: 'ORCA-9',
      state: 'waiting',
      needsYou: true,
      ask: { kind: 'inbox' }
    })
    act(() =>
      root.render(
        <HostTeamMembers
          groups={[{ host: null, members: [nova], offline: null }]}
          hostName="m1"
          now={NOW}
          locale="en"
          onAnswer={onAnswer}
          onOpenLink={vi.fn()}
          onOpenTerminal={onOpenTerminal}
          pairedHosts={PAIRED}
          onOpenPaired={onOpenPaired}
          onPair={onPair}
        />
      )
    )

    expect(document.body.querySelector('[aria-label="Answer in Inbox"]')).toBeNull()
    act(() => button('Answer, Nova').click())
    act(() => button('Nova, Waiting for your answer').click())
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onAnswer).toHaveBeenCalledWith(nova)
    expect(button('Nova, Waiting for your answer').getAttribute('aria-expanded')).toBe('false')
  })
})
