import { replaceAgentStatuses } from './agent-statuses-by-pane-key'

/** Test stores: writes one row (null removes it) the way the slice does, as a fresh map. */
export function putAgentStatus<V>(
  holder: { agentStatusByPaneKey: ReadonlyMap<string, V> },
  paneKey: string,
  entry: V | null
): void {
  holder.agentStatusByPaneKey = replaceAgentStatuses(holder.agentStatusByPaneKey, [
    [paneKey, entry]
  ])
}
