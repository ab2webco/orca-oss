import type { TeamSidebarProject } from './team-sidebar-model'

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
  /** An execution host id; null shows every host. */
  hostId: string | null
  pinned: readonly string[]
}

export type TeamSidebarProjectGroups<T extends TeamSidebarProjectEntry = TeamSidebarProjectEntry> =
  {
    pinned: T[]
    active: T[]
    recent: T[]
    others: T[]
  }

export type TeamSidebarProjectList<T extends TeamSidebarProjectEntry = TeamSidebarProjectEntry> = {
  /** Rows the host filter lets through; the heading reads `shown of total` while it is on. */
  shown: number
  total: number
  filtered: boolean
  body: TeamSidebarProjectGroups<T>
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

// Why first: a project waiting on the person is the one they came to the list for (ORCA-1783).
const needsYouFirst =
  (then: (a: TeamSidebarProjectEntry, b: TeamSidebarProjectEntry) => number) =>
  (a: TeamSidebarProjectEntry, b: TeamSidebarProjectEntry): number =>
    Number(b.needsYou > 0) - Number(a.needsYou > 0) || then(a, b)

/**
 * Pinned, Active now, Recent, then Others, each with the projects that need the person first. No
 * chip or search narrows it: the rail's Search finds a project by name (ORCA-1783).
 */
export function teamSidebarProjectList<T extends TeamSidebarProjectEntry>(
  entries: readonly T[],
  filter: TeamSidebarProjectFilter,
  now: number
): TeamSidebarProjectList<T> {
  const matched = entries.filter((entry) => isOnHost(entry, filter.hostId))
  const pinnedNames = new Set(filter.pinned)
  const pinned = matched.filter((entry) => pinnedNames.has(entry.key))
  const rest = matched.filter((entry) => !pinnedNames.has(entry.key))
  const active = rest.filter(isActiveProject)
  const recent = rest.filter((entry) => !isActiveProject(entry) && isRecentProject(entry, now))
  const others = rest.filter((entry) => !isActiveProject(entry) && !isRecentProject(entry, now))
  return {
    shown: matched.length,
    total: entries.length,
    filtered: filter.hostId !== null,
    body: {
      pinned: pinned.sort(needsYouFirst(byActivity)),
      active: active.sort(needsYouFirst(byActivity)),
      recent: recent.sort(needsYouFirst(byActivity)),
      others: others.sort(needsYouFirst(byName))
    }
  }
}

/**
 * The projects the list holds: never the open one, which the header and its team show, nor one a
 * lead row above already opens, so no project is listed twice (ORCA-1783).
 */
export function teamSidebarListedProjects<T extends Pick<TeamSidebarProjectEntry, 'key'>>(
  rows: readonly T[],
  openKey: string | null,
  leadProjectKeys: ReadonlySet<string>
): T[] {
  return rows.filter((row) => row.key !== openKey && !leadProjectKeys.has(row.key))
}
