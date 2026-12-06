// Client-side work-item filtering for the board/list preset filters. Plane's
// self-hosted REST API v1 ignores the ?pql= query param filterToPql builds, so
// the preset filters (Asignado / Created / Todo abierto / Hecho) must be
// applied here on the already-fetched items rather than trusting the server.
import type { PlaneWorkItem, PlaneWorkItemFilter } from '../../shared/plane-types'

// Plane state groups: backlog | unstarted | started | completed | cancelled.
const OPEN_STATE_GROUPS: ReadonlySet<string> = new Set(['backlog', 'unstarted', 'started'])
const CLOSED_STATE_GROUPS: ReadonlySet<string> = new Set(['completed', 'cancelled'])

// Pure per-item predicate, so a paged list can stop once it has enough
// matches. `viewerId` is the current user's id for the client that produced
// the item; null when it could not be resolved. For `assigned`/`created` a
// null viewer degrades to the open set (never an empty list) -- the only
// acceptable degradation.
export function planeWorkItemMatchesFilter(
  item: PlaneWorkItem,
  filter: PlaneWorkItemFilter,
  viewerId: string | null
): boolean {
  if (filter === 'everything') {
    // "Todos": every item in scope, regardless of state or assignee/creator.
    return true
  }
  if (filter === 'done') {
    return CLOSED_STATE_GROUPS.has(item.state.group)
  }
  if (filter === 'assigned' && viewerId) {
    return item.assignees?.some((assignee) => assignee.id === viewerId) ?? false
  }
  if (filter === 'created' && viewerId) {
    return item.createdBy === viewerId
  }
  // 'all' -> "Todo abierto": open items only.
  return OPEN_STATE_GROUPS.has(item.state.group)
}

export function filterPlaneWorkItems(
  items: PlaneWorkItem[],
  filter: PlaneWorkItemFilter,
  viewerId: string | null
): PlaneWorkItem[] {
  return items.filter((item) => planeWorkItemMatchesFilter(item, filter, viewerId))
}

// Only the viewer-scoped filters need the current user's id resolved.
export function filterNeedsViewer(filter: PlaneWorkItemFilter): boolean {
  return filter === 'assigned' || filter === 'created'
}
