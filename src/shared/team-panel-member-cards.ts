import { agentToolLabelOf } from './agent-tool-label'
import type { GamePausedMember } from './orchestrator-game-member-sessions'
import type { GameQueuedMember } from './orchestrator-game-queued-members'
import {
  characterKeyOf,
  memberNameOf,
  memberRosterOf,
  type GameMemberName
} from './orchestrator-game-member-names'
import { GAME_LEAD_DEFAULT_NAME } from './orchestrator-game-lead'
import { gameAdvisorDecisionsOf } from './orchestrator-game-member-advisor'
import { teamAgentModelOf } from './team-panel-agent-model'
import { teamStewardOf } from './team-panel-steward'
import type { GameAgent, GameReview, OrchestratorGameState } from './orchestrator-game-state'
import { teamFlowPhaseOf } from './team-flow-phase'
import {
  isFinishedWork,
  isPendingMember,
  isRedCiReview,
  memberAskOf,
  shownConditionOf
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
  TeamPullRequest,
  TeamStatus
} from './team-panel-model-types'
import { ticketOf } from './team-panel-member-ticket'
import { teamHostOf } from './team-panel-host'

export type TeamCards = { lead: TeamLeadCard; members: TeamMemberCard[] }

type Work = { review: GameReview | null; workItem: GameAgent['workItem'] | null }

const STATUS_RANK: Record<TeamStatus, number> = {
  attention: 0,
  failed: 1,
  risk: 2,
  working: 3,
  done: 4,
  idle: 5,
  closed: 6
}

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

// Why: the roster folds `Merlín` and `Merlin` into one key, so the look never follows the pane.
const characterOf = (roster: readonly GameMemberName[], shown: string | null): string | null => {
  const name = (memberNameOf(shown) ?? shown)?.trim()
  return name ? characterKeyOf(roster, name) : null
}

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
    found: agent.found === true
  }
}

function offlineCardOf(
  member: GamePausedMember | GameQueuedMember,
  condition: 'paused' | 'queued',
  roster: readonly GameMemberName[],
  given: string | null
): TeamMemberCard {
  const paused = condition === 'paused' ? (member as GamePausedMember) : null
  const queued = condition === 'queued' ? (member as GameQueuedMember) : null
  const since = paused ? Date.parse(paused.since) : Number.NaN
  return {
    paneKey: `${condition}:${member.ticket}`,
    terminalHandle: paused?.terminal ?? null,
    worktreeId: null,
    host: { kind: 'local' },
    name: given ?? member.ticket,
    agentType: paused?.agent ?? null,
    status: condition === 'paused' ? 'risk' : 'idle',
    condition,
    since: Number.isNaN(since) ? null : since,
    liveAction: null,
    model: null,
    account: null,
    characterKey: characterOf(roster, given),
    ticket: { identifier: member.ticket, title: null, url: null, statusGroup: null },
    branch: null,
    flowPhase: null,
    summary: null,
    pr: null,
    needsYou: false,
    limitResetsAt: null,
    found: false,
    ...(queued ? { queue: { position: queued.position, waitingOn: queued.waitingOn } } : {})
  }
}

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
    model: teamAgentModelOf(leader, state.lead),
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
    ...live.map((one, at) => memberCardOf(one, state, questionTickets, roster, names[at] ?? null)),
    ...(state.pausedMembers ?? []).map((one, at) =>
      offlineCardOf(one, 'paused', roster, offlineNames[at] ?? null)
    ),
    ...(state.queuedMembers ?? []).map((one, at) =>
      offlineCardOf(one, 'queued', roster, offlineNames[pausedCount + at] ?? null)
    )
  ]
    .map((card, index) => ({ card, index }))
    .sort((a, b) => STATUS_RANK[a.card.status] - STATUS_RANK[b.card.status] || a.index - b.index)
    .map(({ card }) => card)
  const waitingOn = members.filter(isPendingMember).length
  // Why (ORCA-1205): a lead whose turn ended still coordinates while members work.
  const condition = leaderCondition === 'done' && waitingOn > 0 ? 'idle' : leaderCondition
  return { lead: { ...lead, condition, waitingOn }, members }
}
