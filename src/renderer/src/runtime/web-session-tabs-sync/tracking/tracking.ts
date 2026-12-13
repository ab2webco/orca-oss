// ORCA-1718 stand-in: upstream's list-all result guard only; receipt tracking is not ported.
import type { SessionTabsListAllResult } from '../state'

export function isSessionTabsListAllResult(value: unknown): value is SessionTabsListAllResult {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    Array.isArray((value as { snapshots?: unknown }).snapshots)
  )
}
