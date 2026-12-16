import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { GameOwnerQuestionHost } from '@/components/game-inbox/game-owner-questions-across-hosts'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

/** One project's open questions for the person, on the host that asked them. */
export type TeamsHomeQuestionGroup = {
  key: string
  project: string
  /** null is this computer's runtime. */
  environmentId: string | null
  worktreeId: string | null
  questions: GameOwnerQuestion[]
}

const askedAt = (question: GameOwnerQuestion): number => Date.parse(question.askedAt) || 0

/**
 * Every host's open questions as one list, the project waiting longest first: the question that has
 * blocked work the longest is the one to answer first (ORCA-1783).
 */
export function teamsHomeQuestionGroups(
  hosts: readonly GameOwnerQuestionHost[]
): TeamsHomeQuestionGroup[] {
  const groups = hosts.flatMap((host) =>
    host.projects
      .filter((project) => project.questions.length > 0)
      .map((project) => ({
        key: `${host.environmentId ?? 'local'}\u0000${project.repoId}`,
        project: project.repoName,
        environmentId: host.environmentId,
        worktreeId: project.worktreeId,
        questions: [...project.questions].sort((a, b) => askedAt(a) - askedAt(b))
      }))
  )
  return groups.sort(
    (a, b) =>
      askedAt(a.questions[0]!) - askedAt(b.questions[0]!) || a.project.localeCompare(b.project)
  )
}

/** Open questions per project name, to mark each team that waits on the person. */
export function teamsHomeQuestionsByProject(
  groups: readonly TeamsHomeQuestionGroup[]
): ReadonlyMap<string, number> {
  const byProject = new Map<string, number>()
  for (const group of groups) {
    byProject.set(group.project, (byProject.get(group.project) ?? 0) + group.questions.length)
  }
  return byProject
}

/** The teams in the order to look at them: waiting on the person, then working, then by name. */
export function teamsHomeTeams(
  rows: readonly TeamSidebarLeadRow[],
  questions: ReadonlyMap<string, number>
): TeamSidebarLeadRow[] {
  const asks = (row: TeamSidebarLeadRow): number =>
    (questions.get(row.projectName) ?? 0) + (row.team?.waiting ?? 0)
  return [...rows].sort(
    (a, b) =>
      Number(asks(b) > 0) - Number(asks(a) > 0) ||
      (b.team?.working ?? 0) - (a.team?.working ?? 0) ||
      a.projectName.localeCompare(b.projectName)
  )
}

/** What the header counts: teams, the members they run, how many work now and on how many hosts. */
export function teamsHomeCounts(rows: readonly TeamSidebarLeadRow[]): {
  teams: number
  members: number
  working: number
  hosts: number
} {
  return {
    teams: rows.length,
    members: rows.reduce((sum, row) => sum + (row.team?.members ?? 0), 0),
    working: rows.reduce((sum, row) => sum + (row.team?.working ?? 0), 0),
    hosts: new Set(rows.map((row) => row.hostId)).size
  }
}

/** The hosts whose questions could not be read, by environment (null is this computer). */
export function teamsHomeUnreadQuestionHosts(
  hosts: readonly GameOwnerQuestionHost[]
): (string | null)[] {
  return hosts.filter((host) => host.status === 'unavailable').map((host) => host.environmentId)
}

/**
 * The open project's team counted from its own cards, which this window reads live; its host's
 * registry count can lag them or leave out members on other hosts.
 */
export function teamsHomeWithOpenTeam(
  rows: readonly TeamSidebarLeadRow[],
  openMembers: readonly { status: TeamStatus }[] | null
): TeamSidebarLeadRow[] {
  if (!openMembers) {
    return [...rows]
  }
  const team = {
    members: openMembers.length,
    working: openMembers.filter((one) => one.status === 'working').length,
    waiting: openMembers.filter((one) => one.status === 'attention').length
  }
  return rows.map((row) => (row.current ? { ...row, team } : row))
}
