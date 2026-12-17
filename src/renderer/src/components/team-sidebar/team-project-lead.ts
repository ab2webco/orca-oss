import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { teamSidebarLeadSources, type TeamSidebarLeadRow } from './team-sidebar-leads'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import {
  useTeamLeadReads,
  useTeamSidebarLeads,
  type TeamLeadReadState
} from './use-team-sidebar-leads'

/**
 * Where a project's lead runs, from every host's lead registry (ORCA-1783). `checking`: a host has
 * not answered yet; `unread`: a host did not answer, so a lead there would not show.
 */
export type TeamProjectLead =
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'lead'; lead: TeamSidebarLeadRow }
  | { kind: 'unread'; hosts: string[] }

/** A workspace's project as the lead registries see it: its name, its repo, and whose registry holds its lead. */
export type TeamProjectRef = { name: string; repoId: string; leadHostId: string }

function isProjectLead(row: TeamSidebarLeadRow, project: TeamProjectRef): boolean {
  // Why the repo on the same registry: two clones with one folder name are two projects there.
  if (row.hostId === project.leadHostId && row.worktreeId) {
    return getRepoIdFromWorktreeId(row.worktreeId) === project.repoId
  }
  // Why the name across hosts: no project id spans hosts yet (ORCA-1790).
  return row.projectName === project.name
}

/**
 * One rule for every Start: a project with a lead on any host offers that lead, never a second one.
 * A host that did not answer is unknown, not a lead: Start stays, with a note naming the host.
 */
export function teamProjectLeadOf(args: {
  rows: readonly TeamSidebarLeadRow[]
  project: TeamProjectRef | null
  reads: readonly { hostLabel: string; state: TeamLeadReadState }[]
}): TeamProjectLead {
  const { project } = args
  if (project === null) {
    return { kind: 'none' }
  }
  const lead = args.rows.find((row) => isProjectLead(row, project))
  if (lead) {
    return { kind: 'lead', lead }
  }
  // Why a pending read first: it ends within 30 s, a 15 s status check then the 15 s game.leads read.
  if (args.reads.some((read) => read.state === 'pending')) {
    return { kind: 'checking' }
  }
  const failed = args.reads.filter((read) => read.state === 'failed').map((read) => read.hostLabel)
  return failed.length > 0 ? { kind: 'unread', hosts: failed } : { kind: 'none' }
}

/** Whether Start must wait: the project has a lead, or a host has not answered yet. */
export function teamProjectLeadBlocksStart(projectLead: TeamProjectLead): boolean {
  return projectLead.kind === 'lead' || projectLead.kind === 'checking'
}

/** A workspace's project for the lead registries; null when it is not loaded. */
export function useWorktreeProject(worktreeId: string | null): TeamProjectRef | null {
  // Why shallow: the selector builds a new object, and equal fields must keep the last one.
  return useAppStore(
    useShallow((s) => {
      const worktree = worktreeId ? s.getKnownWorktreeById(worktreeId) : null
      const repo = worktree ? s.repos.find((one) => one.id === worktree.repoId) : undefined
      return repo
        ? {
            name: repo.displayName,
            repoId: repo.id,
            leadHostId: teamSidebarLeadSources([getRepoExecutionHostId(repo)])[0]!
          }
        : null
    })
  )
}

/** Where the given project's lead runs now, on this computer or any paired host. */
export function useTeamProjectLead(project: TeamProjectRef | null): TeamProjectLead {
  const rows = useTeamSidebarLeads()
  const reads = useTeamLeadReads()
  const hostLabelOf = useTeamSidebarHostLabel()
  return useMemo(
    () =>
      teamProjectLeadOf({
        rows,
        project,
        reads: reads.map((read) => ({ hostLabel: hostLabelOf(read.hostId), state: read.state }))
      }),
    [hostLabelOf, project, reads, rows]
  )
}
