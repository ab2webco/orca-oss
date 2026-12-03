import type { GameStatusGroup } from './orchestrator-game-state'

/** A tracker's state, as the game's status groups read it. */
const REVIEW_NAME = /review|qa|testing|verify/i

export function statusGroupOfPlane(group: string, name: string): GameStatusGroup {
  switch (group) {
    case 'backlog':
      return 'backlog'
    case 'unstarted':
      return 'todo'
    case 'started':
      return REVIEW_NAME.test(name) ? 'review' : 'in_progress'
    case 'completed':
      return 'done'
    case 'cancelled':
      return 'cancelled'
    default:
      return 'unknown'
  }
}

// Why: Linear, Jira and issue trackers expose free-form state names to the agent surface.
const NAME_GROUPS: readonly [RegExp, GameStatusGroup][] = [
  [/cancel|won.?t|duplicate/i, 'cancelled'],
  [/done|closed|complete|resolved|merged/i, 'done'],
  [REVIEW_NAME, 'review'],
  [/progress|doing|started|active/i, 'in_progress'],
  [/backlog|icebox/i, 'backlog'],
  [/to.?do|open|unstarted|ready|new/i, 'todo']
]

export function statusGroupOfName(name: string): GameStatusGroup {
  return NAME_GROUPS.find(([pattern]) => pattern.test(name))?.[1] ?? 'unknown'
}

// Why: Jira's category is reliable for todo/doing/done; the name is still needed for review and cancelled.
export function statusGroupOfJira(categoryKey: string, name: string): GameStatusGroup {
  const named = statusGroupOfName(name)
  switch (categoryKey) {
    case 'new':
      return named === 'backlog' ? 'backlog' : 'todo'
    case 'indeterminate':
      return named === 'review' ? 'review' : 'in_progress'
    case 'done':
      return named === 'cancelled' ? 'cancelled' : 'done'
    default:
      return named
  }
}
