import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { agentToolLabelOf } from '../../../../shared/agent-tool-label'
import { redactDispatchCapability } from '../../../../shared/dispatch-capability-redaction'
import { memberNameOf } from '../../../../shared/orchestrator-game-member-names'
import { gameAgentOf } from '../../../../shared/orchestrator-game-state'
import { ticketInText } from '../../../../shared/orchestrator-game-ticket-id'
import { teamLeadToneOfCondition } from '../../../../shared/team-panel-member-cards'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { memberAskOf } from '../../../../shared/team-member-shown-state'

/**
 * Another lead's member as the open team's card reads it, from the status row this window sees: the
 * same name, ticket, condition and live action, so its row says what the open team's row says
 * (ORCA-1783). `offline`: its lead's host did not answer, so nothing it shows is live.
 */
export function teamSidebarLeadMemberCardOf(
  entry: AgentStatusEntry,
  worktreeId: string,
  offline: boolean
): TeamMemberCard {
  const agent = gameAgentOf(
    {
      paneKey: entry.paneKey,
      state: entry.state,
      agentType: entry.agentType ?? null,
      displayName: entry.orchestration?.displayName?.trim() || null,
      taskTitle: entry.orchestration?.taskTitle?.trim() || entry.prompt.trim() || null,
      toolName: entry.toolName ?? null,
      toolInput: entry.toolInput ?? null,
      restoredUnconfirmed: entry.restoredUnconfirmed === true
    },
    null
  )
  const shown = agent.displayName ?? entry.paneKey
  const identifier = ticketInText(shown)
  const ask = offline ? null : memberAskOf(agent, false)
  const needsYou = !offline && (ask !== null || agent.state === 'waiting')
  const condition = offline ? 'unreachable' : agent.state
  const active = !offline && (agent.state === 'working' || agent.state === 'waiting')
  return {
    paneKey: entry.paneKey,
    terminalHandle: entry.terminalHandle ?? null,
    worktreeId,
    host: { kind: 'local' },
    name: memberNameOf(shown) ?? identifier ?? shown,
    agentType: agent.agentType,
    status: needsYou ? 'attention' : teamLeadToneOfCondition(condition),
    condition,
    since: entry.stateStartedAt,
    liveAction:
      active && agent.toolName
        ? {
            kind: 'tool',
            tool: agentToolLabelOf(agent.toolName),
            detail: agent.toolInput ? redactDispatchCapability(agent.toolInput) : null
          }
        : null,
    model: null,
    account: null,
    characterKey: null,
    ticket: identifier ? { identifier, title: null, url: null, statusGroup: null } : null,
    flowPhase: null,
    summary: null,
    pr: null,
    needsYou,
    ask,
    limitResetsAt: null,
    found: false
  }
}

/** Who on a team works and who needs the person, from the member cards shown. */
export function teamSidebarLeadMemberCounts(cards: readonly TeamMemberCard[]): {
  working: number
  waiting: number
} {
  return {
    working: cards.filter((card) => card.status === 'working').length,
    waiting: cards.filter((card) => card.needsYou).length
  }
}
