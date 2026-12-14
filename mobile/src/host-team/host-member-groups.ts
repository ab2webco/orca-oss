import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import type { HostLeadEntry } from './host-team-model'

/** One machine's members on the Team view; `host` null is the computer the phone is on. */
export type HostMemberGroup = {
  host: string | null
  members: TeamMemberRow[]
  /** The lead's machine reading says it does not answer; when it last did, if known. */
  offline: { lastSeenAt: number | null } | null
}

function offlineHosts(entries: readonly HostLeadEntry[]): Map<string, number | null> {
  const offline = new Map<string, number | null>()
  for (const entry of entries) {
    const machines = entry.view.work.machines
    for (const machine of machines?.kind === 'ready' ? machines.value : []) {
      if (machine.host.kind === 'remote' && machine.reading.kind === 'unreachable') {
        offline.set(machine.host.name, machine.reading.lastSeenAt)
      }
    }
  }
  return offline
}

/** Every lead's members by the machine they run on: this computer, the others by name, offline ones last. */
export function hostMemberGroupsOf(entries: readonly HostLeadEntry[]): HostMemberGroup[] {
  const byHost = new Map<string | null, TeamMemberRow[]>()
  for (const member of entries.flatMap((entry) => entry.view.members)) {
    byHost.set(member.host, [...(byHost.get(member.host) ?? []), member])
  }
  const offline = offlineHosts(entries)
  // Why offline last: a machine that does not answer has nothing to open, so it never pushes live ones down.
  const rank = (host: string | null): number => (host === null ? 0 : offline.has(host) ? 2 : 1)
  return [...byHost.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a ?? '').localeCompare(b ?? ''))
    .map(([host, members]) => ({
      host,
      members,
      offline: host !== null && offline.has(host) ? { lastSeenAt: offline.get(host) ?? null } : null
    }))
}
