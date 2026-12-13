import type { AgentStatusEntry as UpstreamAgentStatusEntry } from './agent-status/contracts/agent-status-types'

/** Upstream v1.4.304's status fields its copied chat status reads; our hosts do not publish them yet. */
export type UpstreamOnlyAgentStatusFields = Pick<
  UpstreamAgentStatusEntry,
  | 'subagentObservation'
  | 'workingMode'
  | 'structuredHostOwned'
  | 'mainAgent'
  | 'children'
  | 'terminalResumeEligible'
>
