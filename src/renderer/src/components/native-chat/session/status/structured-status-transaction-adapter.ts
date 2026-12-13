import type { AgentStatusBatchTransaction as OwnTransaction } from '@/store/slices/agent-status'
import type {
  AgentStatusBatchTransaction as UpstreamTransaction,
  AgentStatusBatchUpdate as UpstreamUpdate
} from '@/store/slices/agent-status/contracts/agent-status-contract'

type OwnUpdate = Parameters<OwnTransaction['apply']>[0]

/** Upstream's projection writes through our store's batch: its program-status facet has no row
 *  field here, and its status and provider-session shapes are supersets our store reads in part. */
export function toUpstreamStatusTransaction(own: OwnTransaction): UpstreamTransaction {
  return {
    getState: own.getState,
    afterCommit: own.afterCommit,
    apply: (update: UpstreamUpdate) =>
      update.kind === 'programStatus' ? false : own.apply(update as unknown as OwnUpdate)
  }
}
