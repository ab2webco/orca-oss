// Ours at upstream's path (ORCA-1728): only the command-run shape the verbatim Codex journal reads;
// upstream's adapter contract belongs to its session host, which this repo does not carry.
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalTurnItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'

export type StructuredAgentSessionCommandRun = {
  clientMessageId: string
  turnId: string
  identity: AgentJournalItemIdentity
  resultIdentity: AgentJournalItemIdentity
  running: AgentJournalTurnItem
  /** Only agents declaring `compactInstructions` receive this. */
  instructions?: string
  /** Orca compacts an idle chat on its own. */
  idle?: true
}
