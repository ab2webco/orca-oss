import { describe, expect, it, vi } from 'vitest'
import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import { memberTerminalActionOf } from './member-terminal-action'

const member = (over: Partial<TeamMemberRow>): TeamMemberRow =>
  ({ key: 'k', name: 'Ivo', host: null, terminal: null, ...over }) as TeamMemberRow

const openers = () => ({
  onOpenTerminal: vi.fn(),
  pairedHosts: new Map([['fp-imac', { id: 'host-imac', name: 'iMac' }]]),
  onOpenPaired: vi.fn(),
  onPair: vi.fn()
})

const remote = (peerFingerprint: string, worktreeId: string | null) => ({
  peerFingerprint,
  handle: 'term-ivo',
  worktreeId
})

describe('memberTerminalActionOf', () => {
  it("opens this computer's pane first", () => {
    const open = openers()
    const terminal = { worktreeId: 'w::/a', tabId: 't', terminal: 'term' }
    const action = memberTerminalActionOf(member({ terminal }), open)
    expect(action?.kind).toBe('open')
    action?.run()
    expect(open.onOpenTerminal).toHaveBeenCalledWith(terminal)
  })

  it('opens the pane on a host the phone is paired with, through that host', () => {
    const open = openers()
    const action = memberTerminalActionOf(
      member({ host: 'iMac', remoteTerminal: remote('fp-imac', 'w::/i') }),
      open
    )
    expect(action?.kind).toBe('open')
    action?.run()
    expect(open.onOpenPaired).toHaveBeenCalledWith('host-imac', {
      handle: 'term-ivo',
      worktreeId: 'w::/i'
    })
  })

  it('offers to pair with a host the phone does not know', () => {
    const open = openers()
    const action = memberTerminalActionOf(
      member({ host: 'koombea', remoteTerminal: remote('fp-other', 'w::/k') }),
      open
    )
    expect(action?.kind).toBe('pair')
    action?.run()
    expect(open.onPair).toHaveBeenCalledWith('koombea')
  })

  // Why: pairing again would not help; the host's pane is unknown until it names the workspace.
  it('offers no Pair for a paired host whose member names no workspace', () => {
    const action = memberTerminalActionOf(
      member({ host: 'iMac', remoteTerminal: remote('fp-imac', null) }),
      openers()
    )
    expect(action).toBeNull()
  })

  it('offers nothing for an older desktop that names no host key', () => {
    expect(memberTerminalActionOf(member({ host: 'veteran' }), openers())).toBeNull()
  })
})
