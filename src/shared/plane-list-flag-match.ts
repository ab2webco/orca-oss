import type { PlaneWorkItem } from './plane-types'

export type PlaneListFlagFilter = {
  state?: string
  priority?: string
}

// One rule for `orca plane list --state/--priority` on both sides of the RPC:
// the host applies it to stop paging early, and the CLI applies it again
// because an older host ignores these params. State matches on name, priority
// on the static enum, both case-insensitive.
export function planeWorkItemMatchesListFlags(
  item: PlaneWorkItem,
  flags: PlaneListFlagFilter
): boolean {
  const state = flags.state?.toLowerCase()
  const priority = flags.priority?.toLowerCase()
  return (
    (state === undefined || item.state.name.toLowerCase() === state) &&
    (priority === undefined || (item.priority ?? 'none').toLowerCase() === priority)
  )
}
