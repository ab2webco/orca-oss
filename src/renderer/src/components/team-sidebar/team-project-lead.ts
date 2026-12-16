import { useMemo } from 'react'
import { useAppStore } from '@/store'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import {
  useTeamLeadReads,
  useTeamSidebarLeads,
  type TeamLeadReadState
} from './use-team-sidebar-leads'

/**
 * Where a project's lead runs, from every host's lead registry (ORCA-1783). `unread`: a host did not
 * answer, so it may run that lead unseen; `checking`: a host has not answered yet.
 */
export type TeamProjectLead =
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'lead'; lead: TeamSidebarLeadRow }
  | { kind: 'unread'; hosts: string[] }

/**
 * One rule for every Start: a project with a lead on any host offers that lead, never a second one,
 * and a host that cannot be read is not taken to run none. Projects join by name, as the Leads
 * list joins them, until one project id spans hosts (ORCA-1790).
 */
export function teamProjectLeadOf(args: {
  rows: readonly TeamSidebarLeadRow[]
  projectName: string | null
  reads: readonly { hostLabel: string; state: TeamLeadReadState }[]
}): TeamProjectLead {
  if (args.projectName === null) {
    return { kind: 'none' }
  }
  const lead = args.rows.find((row) => row.projectName === args.projectName)
  if (lead) {
    return { kind: 'lead', lead }
  }
  const failed = args.reads.filter((read) => read.state === 'failed').map((read) => read.hostLabel)
  if (failed.length > 0) {
    return { kind: 'unread', hosts: failed }
  }
  return args.reads.some((read) => read.state === 'pending')
    ? { kind: 'checking' }
    : { kind: 'none' }
}

/** The project name of a workspace, as the Leads list names projects; null when it is not loaded. */
export function useWorktreeProjectName(worktreeId: string | null): string | null {
  return useAppStore((s) => {
    if (!worktreeId) {
      return null
    }
    const worktree = s.getKnownWorktreeById(worktreeId)
    return worktree
      ? (s.repos.find((repo) => repo.id === worktree.repoId)?.displayName ?? null)
      : null
  })
}

/** Where the given project's lead runs now, on this computer or any paired host. */
export function useTeamProjectLead(projectName: string | null): TeamProjectLead {
  const rows = useTeamSidebarLeads()
  const reads = useTeamLeadReads()
  const hostLabelOf = useTeamSidebarHostLabel()
  return useMemo(
    () =>
      teamProjectLeadOf({
        rows,
        projectName,
        reads: reads.map((read) => ({ hostLabel: hostLabelOf(read.hostId), state: read.state }))
      }),
    [hostLabelOf, projectName, reads, rows]
  )
}
