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
