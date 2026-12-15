// Ours at upstream's path (ORCA-1728): the read-only journal view upstream's verbatim Codex turn
// writers consult; our Codex session builds one over the port's in-memory journal store.
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'

export type JournalTimelineView = {
  item(itemId: string): AgentJournalRenderItem | null
  itemBody(itemId: string): AgentJournalItemBody | null
  hasVisibleProviderItemKey(key: string): boolean
  /** The most recently written turn row. */
  newestTurn(): AgentJournalRenderItem | null
  newestWithKeyPrefix(prefix: string): AgentJournalRenderItem | null
  withKeyPrefix(prefix: string): Iterable<AgentJournalRenderItem>
  contextWindowHeld(): boolean
  /** Running turns and calls, pending prompts and live work in insertion order; null spans the chat. */
  unsettled(turnItemId: string | null): Iterable<AgentJournalRenderItem>
  /** A person's Stop, not the provider, ended this turn. */
  stopDecidesTurn(turnId: string, endedAt: number): boolean
  /** A person's Stop caused this turn's failure, ended at endedAt. */
  stopDecidesFailure(turnId: string, endedAt: number): boolean
}
