import { agentToolLabelOf } from './agent-tool-label'
import {
  characterKeyOf,
  memberRosterOf,
  type GameMemberName
} from './orchestrator-game-member-names'
import { characterOf, offlineCardOf } from './team-panel-offline-cards'
import { GAME_LEAD_DEFAULT_NAME } from './orchestrator-game-lead'
import { gameAdvisorDecisionsOf } from './orchestrator-game-member-advisor'
import { teamAgentModelOf } from './team-panel-agent-model'
import { teamStewardOf } from './team-panel-steward'
import type { GameAgent, GameReview, OrchestratorGameState } from './orchestrator-game-state'
import { teamFlowPhaseOf } from './team-flow-phase'
import { memberPhaseOf } from './orchestrator-game-member-phase'
import {
  isFinishedWork,
  isRedCiReview,
  memberAskOf,
  shownConditionOf,
  teamMemberOrder,
  workingMemberCount
} from './team-member-shown-state'
import {
  memberNamesOf,
  offlineMemberNamesOf,
  recordedMemberNameOf
} from './team-panel-member-names'
import type {
  TeamAccount,
  TeamCondition,
  TeamLeadCard,
  TeamLiveAction,
  TeamMemberCard,
  TeamModel,
  TeamPullRequest,
  TeamStatus
} from './team-panel-model-types'
import { ticketOf } from './team-panel-member-ticket'
import { teamHostOf } from './team-panel-host'
import { withSameTicketCards } from './team-panel-same-ticket'

export type TeamCards = { lead: TeamLeadCard; members: TeamMemberCard[] }

type Work = { review: GameReview | null; workItem: GameAgent['workItem'] | null }

const conditionOf = (agent: GameAgent): TeamCondition => {
  const remote = agent.remote
  if (remote?.startFailed) {
    return 'startFailed'
  }
  if (remote?.gone) {
    return 'gone'
  }
  if (remote?.asleep) {
    return 'asleep'
  }
  if (remote && !remote.stateKnown) {
    return 'unreachable'
  }
  if (agent.limit) {
    return agent.limit.loggedOut ? 'loggedOut' : 'limited'
  }
  return agent.state
}

// Why: red is "needs you or failed", amber "at risk", green only "done and verified". Failed CI
// stays on the PR chip, as V28 draws it, so a member fixing it still reads as working.
const statusOf = (condition: TeamCondition, needsYou: boolean, work: Work): TeamStatus => {
  if (needsYou) {
    return 'attention'
  }
  switch (condition) {
    // Why not attention: the owner read a closed session as 'needs me' and expected the lead to come.
    case 'gone':
      return 'closed'
    case 'startFailed':
    case 'loggedOut':
      return 'failed'
    case 'unreachable':
    case 'asleep':
    case 'limited':
    case 'paused':
      return 'risk'
    case 'working':
    case 'starting':
      return 'working'
    case 'waiting':
    case 'idle':
    case 'done':
    case 'queued':
      if (isFinishedWork(work)) {
        return 'done'
      }
      // Why failed: red CI on a stopped member asks for action, yet it asks the person no question.
      return isRedCiReview(work.review) ? 'failed' : 'idle'
  }
}

/** A lead's tone from its condition alone, for a row that leaves the owner's question elsewhere. */
export const teamLeadToneOfCondition = (condition: TeamCondition): TeamStatus =>
  statusOf(condition, false, { review: null, workItem: null })

// Why: a worker's Bash line carries its dispatch capability, a bearer secret no card may show.
const DISPATCH_CAPABILITY = /dcap_[A-Za-z0-9_-]+/g
const redactedDetailOf = (text: string | null | undefined): string | null =>
  text ? text.replace(DISPATCH_CAPABILITY, '[redacted]') : null

// Why: an agent keeps its last tool after it stops; only a working or waiting one is on it now.
const isActive = (agent: GameAgent): boolean =>
  agent.state === 'working' || agent.state === 'waiting'

const liveActionOf = (agent: GameAgent): TeamLiveAction | null => {
  if (!isActive(agent)) {
    return null
  }
  if (agent.activity?.running) {
    const { name, id, url, running } = agent.activity
    return { kind: 'link', name, id, url, running }
  }
  return agent.toolName
    ? {
        kind: 'tool',
        tool: agentToolLabelOf(agent.toolName),
        detail: redactedDetailOf(agent.toolInput)
      }
    : null
}

const pullRequestOf = (review: GameReview | null): TeamPullRequest | null =>
  review && {
    provider: review.provider,
    number: review.number,
    title: review.title,
    url: review.url,
    state: review.state,
    ci: review.ci,
    verdict: review.verdict ?? null,
    perfectMerge: review.perfectMerge ?? null,
    ...(review.gate ? { gate: review.gate } : {})
  }

const accountOf = (agent: GameAgent, state: OrchestratorGameState): TeamAccount | null => {
  if (!agent.account) {
    return null
  }
  const { provider, email, id } = agent.account
  const usage = state.metrics?.claudeAccounts?.find((one) => one.email === email)
  return {
    provider,
    email,
    id,
    usedPercent: usage?.sessionPercent ?? null,
    weeklyPercent: usage?.weeklyPercent ?? null
  }
}

const workOf = (agent: GameAgent): Work => ({
  review: agent.review ?? null,
  workItem: agent.workItem ?? null
})

function memberCardOf(
  agent: GameAgent,
  state: OrchestratorGameState,
  questionTickets: ReadonlySet<string>,
  roster: readonly GameMemberName[],
  given: string | null
): TeamMemberCard {
  const shown = agent.displayName ?? agent.worktree?.displayName ?? agent.paneKey
  const ticket = ticketOf(agent, shown, state.project)
  const work = workOf(agent)
  const condition = shownConditionOf(conditionOf(agent), work)
  const ask = memberAskOf(agent, ticket !== null && questionTickets.has(ticket.identifier))
  // Why the state too: a logged-out member waits on a login, which is no prompt (ORCA-923).
  const needsYou = ask !== null || agent.state === 'waiting'
  const inbox = ticket && state.inboxes?.find((one) => one.key === ticket.identifier)
  return {
    paneKey: agent.paneKey,
    terminalHandle: agent.terminalHandle ?? null,
    // Why: game.state omits a local member's worktree when it is the lead's.
    worktreeId: agent.worktree?.id ?? (agent.remote ? null : (state.worktree?.id ?? null)),
    host: teamHostOf(agent),
    // Why the ticket: with no character to give, the ticket names it once, as the sidebar shows it.
    name: given ?? ticket?.identifier ?? shown,
    agentType: agent.agentType,
    status: statusOf(condition, needsYou, work),
    condition,
    since: agent.stateSince ?? null,
    liveAction: liveActionOf(agent),
    model: teamAgentModelOf(agent),
    account: accountOf(agent, state),
    ...gameAdvisorDecisionsOf(agent.advisor),
    ...teamStewardOf(agent.steward),
    ...(agent.subagents ? { subagents: agent.subagents } : {}),
    characterKey: given ? characterKeyOf(roster, given) : characterOf(roster, agent.displayName),
    ticket,
    branch:
      (agent.worktree?.branch ?? (agent.remote ? null : state.worktree?.branch))?.replace(
        /^refs\/heads\//,
        ''
      ) ?? null,
    flowPhase: teamFlowPhaseOf(agent),
    summary: inbox?.last?.subject ?? null,
    pr: pullRequestOf(work.review),
    needsYou,
    ask,
    limitResetsAt: agent.limit?.resetsAt ?? null,
    found: agent.found === true,
    phase: memberPhaseOf(agent)
  }
}

/**
 * The model the lead's card names: only what its session served, else none. The steward's, the
 * advisor's or the project's choice named Opus 5.5 while the lead's terminal ran Sonnet 5.6 (ORCA-1783).
 */
export const teamLeadModelOf = (
  leader: Pick<GameAgent, 'advisor' | 'launch' | 'steward'>
): TeamModel | null =>
  leader.launch?.source === 'session' && leader.launch.model ? teamAgentModelOf(leader) : null

/** The lead and member cards of a game project; null when the state has no lead. */
export function teamCardsOf(
  state: OrchestratorGameState,
  questionTickets: ReadonlySet<string>,
  ownerAsk: { ticket: string | null } | null = null,
  locale = 'en'
): TeamCards | null {
  const leader = state.agents.find((one) => one.isLeader)
  if (!leader) {
    return null
  }
  const leaderCondition = conditionOf(leader)
  const roster = memberRosterOf({ ...state, config: state.config ?? {} })
  const lead: TeamLeadCard = {
    paneKey: leader.paneKey,
    terminalHandle: leader.terminalHandle ?? null,
    worktreeId: state.worktree?.id ?? null,
    host: teamHostOf(leader),
    // Why leadName first: an older host may still send its own pick, which the card keeps showing.
    name: state.leadName ?? state.lead?.label ?? GAME_LEAD_DEFAULT_NAME,
    agentType: leader.agentType,
    status: statusOf(leaderCondition, leader.state === 'waiting' || ownerAsk !== null, {
      review: null,
      workItem: null
    }),
    condition: leaderCondition,
    since: leader.stateSince ?? null,
    liveAction: liveActionOf(leader),
    model: teamLeadModelOf(leader),
    account: accountOf(leader, state),
    ...gameAdvisorDecisionsOf(leader.advisor),
    ...teamStewardOf(leader.steward),
    ...(leader.subagents ? { subagents: leader.subagents } : {}),
    characterKey: null,
    isNameDefault: !state.lead?.label,
    branch: state.worktree?.branch?.replace(/^refs\/heads\//, '') ?? null,
    ownerAsk
  }
  const live = state.agents.filter((one) => one.isMember && !one.isLeader)
  const offline = [...(state.pausedMembers ?? []), ...(state.queuedMembers ?? [])]
  const recorded = offline.map((one) => recordedMemberNameOf(one.name))
  const names = memberNamesOf(
    live,
    roster,
    [lead.name, ...recorded.flatMap((one) => (one ? [one] : []))],
    locale
  )
  const offlineNames = offlineMemberNamesOf(
    recorded,
    roster,
    [lead.name, ...names.flatMap((one) => (one ? [one] : []))],
    locale
  )
  const pausedCount = state.pausedMembers?.length ?? 0
  const members = [
    // Why not the host's order: it lists worktrees by their last output, which moves every read.
    ...withSameTicketCards(
      live.map((one, at) => memberCardOf(one, state, questionTickets, roster, names[at] ?? null)),
      live
    ).sort(teamMemberOrder),
    // Why last, as recorded: neither runs a turn, and the queue keeps its own positions.
    ...(state.pausedMembers ?? []).map((one, at) =>
      offlineCardOf(one, 'paused', roster, offlineNames[at] ?? null)
    ),
    ...(state.queuedMembers ?? []).map((one, at) =>
      offlineCardOf(one, 'queued', roster, offlineNames[pausedCount + at] ?? null)
    )
  ]
  const waitingOn = workingMemberCount(members)
  // Why (ORCA-1205): a lead whose turn ended still coordinates while members work.
  const condition = leaderCondition === 'done' && waitingOn > 0 ? 'idle' : leaderCondition
  return { lead: { ...lead, condition, waitingOn }, members }
}
