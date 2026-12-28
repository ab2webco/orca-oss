import type { AgentStatusState } from './agent-status-types'

/**
 * Whether a row restored from disk reads idle. A turn may have ended while Orca was down (ORCA-1130);
 * a prompt waiting on the person could not be answered then, so it keeps waiting while its PTY may
 * live, and goes once its host knows that PTY is gone (ORCA-1783).
 */
export const isUnconfirmedRestoredRow = (row: {
  state: AgentStatusState
  restoredUnconfirmed?: boolean
  noLiveTerminal?: true
}): boolean =>
  row.restoredUnconfirmed === true &&
  (row.noLiveTerminal === true || (row.state !== 'waiting' && row.state !== 'blocked'))
