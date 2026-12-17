import type { TeamSidebarProjectChip } from '../../../../shared/team-sidebar-project-prefs'
import {
  teamSidebarProjectList,
  type TeamSidebarProjectEntry
} from '@/components/team-sidebar/team-sidebar-project-list'
import { updateTeamSidebarProjectPrefs } from '@/components/team-sidebar/team-sidebar-project-prefs-store'
import { useSidebarListScopeStore } from './sidebar-list-scope-store'

export type SidebarListScopeFilter = {
  chip: TeamSidebarProjectChip
  /** An execution host id; null keeps every host. */
  hostId: string | null
  query: string
}

/** The repos the one list keeps under its chips, host and search; null when none of them narrows it. */
export function sidebarListScopeRepoIds(
  projects: readonly TeamSidebarProjectEntry[],
  filter: SidebarListScopeFilter,
  hostOfRepo: (repoId: string) => string | undefined,
  now: number
): string[] | null {
  if (filter.chip === 'all' && filter.hostId === null && filter.query.trim() === '') {
    return null
  }
  const { body } = teamSidebarProjectList(projects, { ...filter, pinned: [] }, now)
  const kept =
    body.kind === 'flat'
      ? body.rows
      : [...body.pinned, ...body.active, ...body.recent, ...body.others]
  // Why per repo: a project folds one repo per host, and the host filter keeps only that host's.
  return kept.flatMap((project) =>
    project.repoIds.filter((id) => filter.hostId === null || hostOfRepo(id) === filter.hostId)
  )
}

/** Back to every project on every host with no search: the list's Clear filters clears these too. */
export function clearSidebarListScope(): void {
  useSidebarListScopeStore.setState({ query: '' })
  updateTeamSidebarProjectPrefs((before) => ({ ...before, chip: 'all', hostId: null }))
}
