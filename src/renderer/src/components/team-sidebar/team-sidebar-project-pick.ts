import { useAppStore } from '@/store'
import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { openTeamSidebarLocalRepo } from './team-sidebar-project-open'
import { teamSidebarProjects, type TeamSidebarProject } from './team-sidebar-model'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { useTeamSidebarLeadRowsStore } from './use-team-sidebar-leads'

export type TeamSidebarProjectPick = Pick<
  TeamSidebarProject,
  'repoId' | 'localRepoId' | 'latestWorktreeId'
> & { leads: readonly TeamSidebarLeadRow[] }

/** A project with a lead opens its team; one without opens its newest workspace (ORCA-1757). */
export function selectTeamSidebarProject(row: TeamSidebarProjectPick): void {
  const lead = row.leads.find((one) => one.current) ?? row.leads[0]
  if (lead) {
    selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey ?? '', worktreeId: lead.worktreeId })
    return
  }
  if (row.latestWorktreeId === null && row.localRepoId) {
    void openTeamSidebarLocalRepo(row.localRepoId)
    return
  }
  selectTeamSidebarRow({ kind: 'project', repoId: row.repoId, worktreeId: row.latestWorktreeId })
}

/**
 * Opens the project a repo belongs to as its Team row would, on whichever host holds it: the
 * rail's Search is the one way to find a project by name (ORCA-1783). False: no such repo.
 */
export function openTeamSidebarProjectOfRepo(repoId: string): boolean {
  const { repos, worktreesByRepo } = useAppStore.getState()
  const name = repos.find((repo) => repo.id === repoId)?.displayName
  if (name === undefined) {
    return false
  }
  const sameName = repos
    .filter((repo) => repo.displayName === name)
    .map((repo) => {
      const hostId = getRepoExecutionHostId(repo)
      return {
        id: repo.id,
        displayName: name,
        hostId,
        hostLabel: hostId,
        local: hostId === LOCAL_EXECUTION_HOST_ID
      }
    })
  const [project] = teamSidebarProjects(sameName, worktreesByRepo)
  const leads = useTeamSidebarLeadRowsStore
    .getState()
    .rows.filter((row) => row.projectName === name)
  selectTeamSidebarProject({ ...project, leads })
  return true
}
