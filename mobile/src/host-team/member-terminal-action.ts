import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import type { PairedHost } from './host-peer-fingerprint'

export type MemberTerminalOpeners = {
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
  /** The phone's own paired hosts, by key fingerprint. */
  pairedHosts: ReadonlyMap<string, PairedHost>
  onOpenPaired: (hostId: string, remote: { handle: string; worktreeId: string }) => void
  /** Pairs the phone with a host it is not paired with yet. */
  onPair: (host: string) => void
}

export type MemberTerminalAction = { kind: 'open' | 'pair'; run: () => void }

/**
 * What a member's terminal button does, the same on the host screen and the Team sheet:
 * this computer's pane, else the pane on a host the phone is paired with, else an offer
 * to pair with the host the desktop names. Null when none applies, or the paired host's
 * member names no workspace.
 */
export function memberTerminalActionOf(
  member: TeamMemberRow,
  openers: MemberTerminalOpeners
): MemberTerminalAction | null {
  const terminal = member.terminal
  if (terminal) {
    return { kind: 'open', run: () => openers.onOpenTerminal(terminal) }
  }
  const remote = member.remoteTerminal
  if (!remote) {
    return null
  }
  const paired = openers.pairedHosts.get(remote.peerFingerprint)
  if (paired) {
    const worktreeId = remote.worktreeId
    // Why null without a workspace: the phone is already paired, so Pair would not help.
    return worktreeId
      ? {
          kind: 'open',
          run: () => openers.onOpenPaired(paired.id, { handle: remote.handle, worktreeId })
        }
      : null
  }
  const host = member.host
  return host ? { kind: 'pair', run: () => openers.onPair(host) } : null
}
