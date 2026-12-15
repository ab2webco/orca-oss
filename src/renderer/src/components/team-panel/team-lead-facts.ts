import type {
  TeamMemberCard,
  TeamPanelModel,
  TeamQueueEntry
} from '../../../../shared/team-panel-model-types'

/**
 * The live facts both the Display and the lead Home show, read once so the two never disagree and
 * each shows in one place: with the Display on, Home leaves these to it (ORCA-1758).
 */
export type TeamLeadFacts = {
  /** Members on the team now, one per Team now row. */
  active: number
  /** What waits for the person, as Bandeja's pending part lists it; null when Orca could not read it. */
  alerts: number | null
  /** PRs in the merge queue; null when the queue was not read. */
  queued: number | null
  /** The queue's next PR, null when it is empty or unread. */
  next: TeamQueueEntry | null
}

/** Not on the team right now: waiting to start, paused until resumed, or its session closed. */
const INACTIVE: ReadonlySet<TeamMemberCard['condition']> = new Set(['queued', 'paused', 'gone'])

/** The members working on something now, as the lead Home's Team now lists them. */
export function activeTeamMembersOf(members: readonly TeamMemberCard[]): TeamMemberCard[] {
  return members.filter((one) => !INACTIVE.has(one.condition))
}

export function teamLeadFactsOf(
  model: Pick<TeamPanelModel, 'queue'> & { members: readonly TeamMemberCard[] },
  alerts: number | null
): TeamLeadFacts {
  const queue = model.queue?.kind === 'ready' ? model.queue.value : null
  return {
    active: activeTeamMembersOf(model.members).length,
    alerts,
    queued: queue ? queue.length : null,
    next: queue ? (queue.find((entry) => entry.position === 1) ?? queue[0] ?? null) : null
  }
}
