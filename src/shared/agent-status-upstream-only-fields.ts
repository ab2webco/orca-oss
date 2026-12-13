import type {
  AgentStatusEntry as UpstreamAgentStatusEntry,
  AgentStatusPayload as UpstreamAgentStatusPayload
} from './agent-status/contracts/agent-status-types'

/** Upstream v1.4.304's status fields its copied chat status reads; our hosts do not publish them yet. */
export type UpstreamOnlyAgentStatusFields = Pick<
  UpstreamAgentStatusEntry,
  | 'subagentObservation'
  | 'workingMode'
  | 'structuredHostOwned'
  | 'mainAgent'
  | 'children'
  | 'terminalResumeEligible'
  | 'programStatus'
>

/** Upstream's structured-session payload fields our store writes onto a row. */
export type StructuredPayloadFields = Pick<UpstreamAgentStatusPayload, 'mainAgent' | 'workingMode'>
