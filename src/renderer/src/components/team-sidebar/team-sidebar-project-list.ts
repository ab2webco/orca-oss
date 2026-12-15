import type { TeamSidebarProject } from './team-sidebar-model'
import type { TeamSidebarProjectChip } from '../../../../shared/team-sidebar-project-prefs'

// Why 7 days: the ticket's Recent; older projects fold into Others (ORCA-1757).
export const TEAM_SIDEBAR_RECENT_MS = 7 * 24 * 60 * 60 * 1000

/** A project row with what happens in it now. */
export type TeamSidebarProjectEntry = TeamSidebarProject & {
  working: number
  /** Open questions plus agents waiting on the person. */
  needsYou: number
  hasLead: boolean
}

export type TeamSidebarProjectFilter = {
  chip: TeamSidebarProjectChip
  /** An execution host id; null shows every host. */
  hostId: string | null
  query: string
  pinned: readonly string[]
}

export type TeamSidebarProjectBody<T extends TeamSidebarProjectEntry = TeamSidebarProjectEntry> =
  | { kind: 'flat'; rows: T[] }
  | { kind: 'groups'; pinned: T[]; active: T[]; recent: T[]; others: T[] }

export type TeamSidebarProjectList<T extends TeamSidebarProjectEntry = TeamSidebarProjectEntry> = {
  /** Rows the filter lets through; the heading reads `shown of total` while a filter is on. */
  shown: number
  total: number
  filtered: boolean
  body: TeamSidebarProjectBody<T>
}

export const isActiveProject = (entry: TeamSidebarProjectEntry): boolean =>
  entry.working > 0 || entry.needsYou > 0

const isRecentProject = (entry: TeamSidebarProjectEntry, now: number): boolean =>
  entry.lastActivityAt > 0 && now - entry.lastActivityAt <= TEAM_SIDEBAR_RECENT_MS

const isOnHost = (entry: TeamSidebarProjectEntry, hostId: string | null): boolean =>
  hostId === null || entry.hosts.some((host) => host.hostId === hostId)

const byActivity = (a: TeamSidebarProjectEntry, b: TeamSidebarProjectEntry): number =>
  b.lastActivityAt - a.lastActivityAt || a.name.localeCompare(b.name)

const byName = (a: TeamSidebarProjectEntry, b: TeamSidebarProjectEntry): number =>
  a.name.localeCompare(b.name)

function chipKeeps(
  chip: TeamSidebarProjectChip,
  entry: TeamSidebarProjectEntry,
  now: number
): boolean {
  switch (chip) {
    case 'all':
      return true
    case 'active':
      return isActiveProject(entry)
    case 'lead':
      return entry.hasLead
    case 'recent':
      return isActiveProject(entry) || isRecentProject(entry, now)
  }
}

/**
 * Pinned, Active now, Recent, then Others; a search or a chip other than All is already a filter, so
 * it lists one flat list by activity, as the approved prototype does (ORCA-1757).
 */
export function teamSidebarProjectList<T extends TeamSidebarProjectEntry>(
  entries: readonly T[],
  filter: TeamSidebarProjectFilter,
  now: number
): TeamSidebarProjectList<T> {
  const query = filter.query.trim().toLowerCase()
  const onHost = entries.filter((entry) => isOnHost(entry, filter.hostId))
  const matched = query
    ? onHost.filter((entry) => entry.name.toLowerCase().includes(query))
    : onHost.filter((entry) => chipKeeps(filter.chip, entry, now))
  const filtered = query !== '' || filter.chip !== 'all' || filter.hostId !== null
  if (query !== '' || filter.chip !== 'all') {
    return {
      shown: matched.length,
      total: entries.length,
      filtered,
      body: { kind: 'flat', rows: [...matched].sort(byActivity) }
    }
  }
  const pinnedNames = new Set(filter.pinned)
  const pinned = matched.filter((entry) => pinnedNames.has(entry.key))
  const rest = matched.filter((entry) => !pinnedNames.has(entry.key))
  const active = rest.filter(isActiveProject)
  const recent = rest.filter((entry) => !isActiveProject(entry) && isRecentProject(entry, now))
  const others = rest.filter((entry) => !isActiveProject(entry) && !isRecentProject(entry, now))
  return {
    shown: matched.length,
    total: entries.length,
    filtered,
    body: {
      kind: 'groups',
      pinned: pinned.sort(byActivity),
      active: active.sort(byActivity),
      recent: recent.sort(byActivity),
      others: others.sort(byName)
    }
  }
}

/** How many projects each chip would list on the chosen host, for the chip's hover title. */
export function teamSidebarChipCounts(
  entries: readonly TeamSidebarProjectEntry[],
  hostId: string | null,
  now: number
): Record<TeamSidebarProjectChip, number> {
  const onHost = entries.filter((entry) => isOnHost(entry, hostId))
  return {
    all: onHost.length,
    active: onHost.filter((entry) => chipKeeps('active', entry, now)).length,
    lead: onHost.filter((entry) => chipKeeps('lead', entry, now)).length,
    recent: onHost.filter((entry) => chipKeeps('recent', entry, now)).length
  }
}
