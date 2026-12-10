import type { TerminalOpenTarget } from '../session/host-terminal-open'
import type { HostLeadEntry } from './host-team-model'

/** The lead's own terminal tab with its Team sheet open, the same target an owner-question banner opens. */
export function hostLeadSessionPath(hostId: string, entry: HostLeadEntry): string {
  const { worktreeId, terminalHandle } = entry.caller
  const query = [
    entry.project ? `name=${encodeURIComponent(entry.project)}` : null,
    `terminal=${encodeURIComponent(terminalHandle)}`,
    'team=open'
  ]
    .filter(Boolean)
    .join('&')
  return `/h/${hostId}/session/${encodeURIComponent(worktreeId)}?${query}`
}

/** A member's own terminal tab on this host, as the Team sheet's Open terminal opens it. */
export function hostMemberTerminalPath(hostId: string, target: TerminalOpenTarget): string {
  const terminal = target.terminal ? `terminal=${encodeURIComponent(target.terminal)}&` : ''
  const tab = `tab=${encodeURIComponent(target.tabId)}`
  return `/h/${hostId}/session/${encodeURIComponent(target.worktreeId)}?${terminal}${tab}`
}
