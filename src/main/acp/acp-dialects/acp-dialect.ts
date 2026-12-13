// Ours at upstream's path (ORCA-1728): what upstream's verbatim MCP form elicitation and Codex
// prompts read from the ACP dialect; the ACP agents themselves are not carried here.
import type { AgentSessionPromptResponse } from '../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type {
  AgentJournalApprovalItem,
  AgentJournalQuestionItem
} from '../../../shared/agent-session/journal/agent-session-journal-types'

export const pendingAcpResolution = {
  state: 'pending',
  selectedOptionId: null,
  resolvedBy: null,
  resolvedAt: null
} as const

export type AcpRequestPresentation = {
  body: AgentJournalApprovalItem | AgentJournalQuestionItem
  reply(response: AgentSessionPromptResponse | null): unknown
  /** A URL request the agent may later report finished with `elicitation/complete`. */
  elicitationId?: string
}
