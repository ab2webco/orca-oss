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
    onAnswer.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const onAnswer = vi.fn()
  const show = (groups: Parameters<typeof HostTeamMembers>[0]['groups']) =>
    act(() =>
      root.render(
        <HostTeamMembers
          groups={groups}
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
  const control = (label: string) => document.body.querySelector(`[aria-label="${label}"]`)

  it('heads each machine with its count and says when one is offline', () => {
    show([
      { host: null, members: [row('Juno', null)], offline: null },
      { host: 'build', members: [row('Sol', 'build')], offline: { lastSeenAt: null } }
    ])
    const shown = container.textContent ?? ''

    expect(shown).toContain('m1 · 1')
    expect(shown).toContain('build · 1')
    expect(shown).toContain(' · Offline')
  })

  it('shows a collapsed member as one compact row: name, a short status and its PR chip', () => {
    const juno = row('Juno', null, {
      ticket: 'ORCA-9',
      model: 'opus',
      live: 'Edit · remote-restart.spec.ts',
      account: { email: 'dev@example.com', usedPercent: 40, weeklyPercent: 10 },
      pr: {
        number: 843,
        url: 'https://x/pull/843',
        state: 'open',
        ci: 'failure',
        ciHistory: [],
        comments: 0,
        gate: null
      }
    })
    show([{ host: null, members: [juno], offline: null }])
    const shown = container.textContent ?? ''

    expect(shown).toContain('Juno')
    expect(shown).toContain('Working')
    expect(shown).toContain('#843')
    expect(shown).not.toContain('remote-restart.spec.ts')
    expect(shown).not.toContain('dev@example.com')
    expect(shown).not.toContain('opus')
    expect(shown).not.toContain('ORCA-9')
    expect(shown.split('m1').length - 1).toBe(1)
    expect(control('Open terminal, Juno')).toBeNull()
  })

  it('expands one member at a time, with its model, ticket, quota and Terminal', () => {
    const juno = row('Juno', null, {
      ticket: 'ORCA-9',
      model: 'opus',
      summary: 'Tests green, opening the PR',
      account: { email: 'dev@example.com', usedPercent: 40, weeklyPercent: 10 }
    })
    show([{ host: null, members: [juno, row('Sol', null, { state: 'idle' })], offline: null }])

    act(() => button('Juno, Working').click())
    const open = container.textContent ?? ''
    expect(open).toContain('dev@example.com')
    expect(open).toContain('opus')
    expect(open).toContain('ORCA-9')
    expect(open).toContain('Tests green, opening the PR')
    act(() => button('Open terminal, Juno').click())
    expect(onOpenTerminal).toHaveBeenCalledWith({
      worktreeId: 'w::/a',
      tabId: 'tab-Juno',
      terminal: 'term-Juno'
    })

    act(() => button('Sol, Idle').click())
    expect(container.textContent).not.toContain('dev@example.com')
    expect(control('Open terminal, Juno')).toBeNull()
    expect(control('Open terminal, Sol')).not.toBeNull()
  })

  it('says a member waits for you in a few words, and sends its answer to the Inbox once opened', () => {
    const nova = row('Nova', null, { state: 'waiting', needsYou: true, ask: { kind: 'inbox' } })
    const kiro = row('Kiro', null, {
      state: 'waiting',
      needsYou: true,
      ask: { kind: 'permission', tool: 'Bash' }
    })
    show([{ host: null, members: [nova, kiro], offline: null }])

    expect(control('Answer in Inbox')).toBeNull()
    act(() => button('Nova, Waiting for you').click())
    act(() => button('Answer in Inbox').click())
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(control('Kiro, Permission prompt')).not.toBeNull()
  })

  it("opens a paired host's member through that host, and offers Pair for an unpaired one", () => {
    show([
      { host: 'iMac', members: [remoteRow('Ivo', 'iMac', 'fp-imac', 'w::/imac')], offline: null },
      {
        host: 'koombea',
        members: [remoteRow('Sol', 'koombea', 'fp-other', 'w::/k')],
        offline: null
      },
      { host: 'veteran', members: [row('Old', 'veteran')], offline: null }
    ])

    act(() => button('Ivo, Working').click())
    act(() => button('Open terminal, Ivo').click())
    expect(onOpenPaired).toHaveBeenCalledWith('host-imac', {
      handle: 'term-Ivo',
      worktreeId: 'w::/imac'
    })
    expect(onOpenTerminal).not.toHaveBeenCalled()
    act(() => button('Sol, Working').click())
    expect(control('Open terminal, Sol')).toBeNull()
    act(() => button('Pair, Sol').click())
    expect(onPair).toHaveBeenCalledWith('koombea')
    // Why: an older desktop names no fingerprint, so the phone cannot say pairing would help.
    act(() => button('Old, Working').click())
    expect(control('Pair, Old')).toBeNull()
    expect(control('Open terminal, Old')).toBeNull()
  })
})
