import type { GameAgent } from './orchestrator-game-state'
import type { GameMemberPhase } from './orchestrator-game-member-phase'
import { ticketInText } from './orchestrator-game-ticket-id'
import { gameReviewerKeyInTextOf, reviewedTicketOf } from './orchestrator-game-reviewer-key'
import { isAskUserQuestionTool } from './agent-question-answered-intent'
import { agentToolLabelOf } from './agent-tool-label'
import {
  finishedSignalOf,
  runDoneWaitOf,
  type MemberFinishedFacts
} from './orchestrator-game-member-finished'
import type { GameWaitingMessage } from './orchestrator-game-inbox'
import { waitingOnYouNextOf } from './orchestrator-game-lead-wait'
import { backgroundWaitNextOf } from './orchestrator-game-background-wait'

const NONE_QUEUED: ReadonlySet<string> = new Set()

const ORPHANED_NEXT = 'orphaned, still working: adopt its work or stop it'

export function idleNextOf(review: GameAgent['review'], queued = NONE_QUEUED): string {
  if (!review) {
    return 'push'
  }
  if (review.state === 'merged') {
    return 'move the ticket to review'
  }
  if (review.state === 'closed') {
    return `check: PR #${review.number} closed`
  }
  if (queued.has(review.url)) {
    return 'wait for the merge queue'
  }
  if (review.ci === 'failure') {
    return 'push: CI failing'
  }
  if (review.ci === 'pending') {
    return review.ciWaiting?.length ? `wait for CI: ${review.ciWaiting.join(', ')}` : 'wait for CI'
  }
  // Why only a lead's gate: a member's own state carries none, and an unread gate offers nothing (ORCA-1516).
  if (review.gate === 'none' && review.ci === 'success') {
    return `game review ${review.number}`
  }
  return readyNextOf(review) ?? `review PR #${review.number}`
}

// Why the shared rule: the next step must not say queue while sweep and the alert refuse it (ORCA-1517).
function readyNextOf(review: NonNullable<GameAgent['review']>): string | null {
  const ready = review.ready
  if (ready?.verdict === 'ready') {
    return `queue PR #${review.number}: ready to merge`
  }
  if (ready?.verdict === 'owner') {
    return ready.why
  }
  if (ready?.blockedBy === 'findings') {
    return `send it the findings on PR #${review.number}, then game review again`
  }
  return review.gate === 'running' ? 'wait for its reviewer' : (ready?.why ?? null)
}

/** A remote member whose host does not answer: its home dispatch is what the lead can still read (ORCA-824). */
export const silentHostNextOf = (host: string, paneKey: string, readError?: string): string =>
  `${host} does not answer${readError ? ` (federationShow ${readError})` : ''}: orca orchestration worker-show --dispatch ${paneKey.replace(/^remote:/, '')}`

/** Its host answered other reads while this member's own failed, so the read is named, not the host (ORCA-1741). */
const memberReadFailedNextOf = (host: string, readError: string | undefined, key: string): string =>
  `${host} answered other reads, but its federationShow of this member failed (${readError ?? 'no reason given'}): read its pane with orca game member ${key}`

const START_ERROR_MAX = 200

// Why: the host's reason goes on one `alert` line, so its newlines must not split it.
function oneLineReasonOf(error: string): string {
  const line = error
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .trim()
  return line.length > START_ERROR_MAX ? `${line.slice(0, START_ERROR_MAX).trimEnd()}…` : line
}

/** What a remote member asks of the lead before its phase does; null when nothing (ORCA-793). */
export function remoteNextOf(agent: GameAgent, ticket: string | null): string | null {
  const remote = agent.remote
  // Why first: the home recorded the failure, so a silent host does not hide it (ORCA-1398).
  if (remote?.startFailed) {
    const why = remote.startError
      ? `: ${oneLineReasonOf(remote.startError)}`
      : ' (no reason was published)'
    return `failed to start on ${remote.host}${why}. Find the cause before launching ${ticket ?? agent.displayName ?? agent.paneKey} again.`
  }
  // Why: a found agent has no dispatch, so lead mail cannot reach it until it is adopted (ORCA-943).
  if (remote && agent.found) {
    const adopt = `orca game adopt ${ticket ?? agent.displayName ?? agent.paneKey}`
    return remote.stateKnown
      ? `found on ${remote.host}: ${adopt} so lead mail reaches it`
      : `found on ${remote.host}, which is not answering now: ${adopt} once it answers`
  }
  if (remote?.stateKnown === false) {
    return remote.hostAnswered
      ? memberReadFailedNextOf(
          remote.host,
          remote.readError,
          ticket ?? agent.displayName ?? agent.paneKey
        )
      : silentHostNextOf(remote.host, agent.paneKey, remote.readError)
  }
  if (remote?.starting) {
    return `starting on ${remote.host}`
  }
  // Why: a finished member's closed terminal is how it ends; its phase says what is next (ORCA-854).
  if (remote?.gone && agent.state !== 'done') {
    const name = ticket ?? agent.paneKey
    // Why rebind first: a terminal replaced outside Orca leaves the member running there (CIN-1297).
    return `gone from ${remote.host}: orca game rebind ${name} if it runs on in another terminal there, else orca game stop ${name}`
  }
  return remote?.earlierLead && remote.ticketDone && finishedSignalOf(agent) !== null
    ? `left by an earlier lead, ticket done: orca game stop ${ticket ?? agent.paneKey}`
    : null
}

/** The linked ticket's status; once a remote member's home Run completed, `done` or what it still waits for. */
export function memberTicketStatusOf(
  agent: MemberFinishedFacts,
  queued = NONE_QUEUED
): string | null {
  if (agent.workItem) {
    return agent.workItem.status || agent.workItem.statusGroup
  }
  if (!agent.remote?.ticketDone) {
    return null
  }
  const wait = runDoneWaitOf(agent, queued)
  return wait ? `run done, ${wait}` : 'done'
}

// Why the name and branch: `game launch` names the member after its ticket before any ticket is linked.
export function ticketOfMember(agent: GameAgent): string | null {
  const texts = [agent.displayName, agent.worktree?.displayName, agent.worktree?.branch]
  const ticket =
    agent.workItem?.identifier.toUpperCase() ??
    texts.map((text) => ticketInText(text)).find(Boolean) ??
    null
  // Why: a ticket's reviewer must never answer for its author in game move, member or stop (ORCA-1516).
  const reviewer = ticket
    ? texts.map((text) => gameReviewerKeyInTextOf(text, ticket)).find(Boolean)
    : null
  return reviewer ?? ticket
}

/** What the lead does next for a member, from its phase alone. */
export function phaseNextOf(
  agent: GameAgent,
  phase: GameMemberPhase,
  queued = NONE_QUEUED
): string {
  switch (phase) {
    case 'finished':
      // Why: sweep never closes a session the lead did not launch (ORCA-914).
      return agent.found
        ? `game stop ${ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey}`
        : 'sweep --close'
    case 'needs-you':
      return agent.limit?.loggedOut ? loggedOutNextOf(agent) : paneAskNextOf(agent)
    case 'limited':
      return limitedNextOf(agent)
    case 'working':
      return 'wait'
    case 'unknown':
      return `read its terminal before acting: orca game member ${ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey}`
    case 'asleep':
      return agent.asleepHandle
        ? `a restart slept its pane: orca terminal wake --terminal ${agent.asleepHandle}`
        : `a restart slept its pane on ${agent.remote?.host ?? 'its host'}: orca game resume-members ${ticketOfMember(agent) ?? agent.paneKey} wakes it`
    case 'idle':
      return (
        reviewerIdleNextOf(agent) ??
        (agent.remote?.ticketDone && !agent.review
          ? `run done with no PR: open one, or game stop ${ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey} if nothing is ahead of main`
          : idleNextOf(agent.review, queued))
      )
  }
}

// Why: a reviewer reports and never pushes, so its idle row must not ask it for a PR (ORCA-1516).
function reviewerIdleNextOf(agent: GameAgent): string | null {
  const key = ticketOfMember(agent)
  return reviewedTicketOf(key) ? `read its review in your inbox, then game stop ${key}` : null
}

// Why the pane: a prompt in a member's terminal is no Inbox question, so no reply can answer it (ORCA-1231).
const paneAskNextOf = (agent: GameAgent): string => {
  const where = `in its pane: open ${agent.terminalHandle ?? agent.displayName ?? agent.paneKey}`
  if (isAskUserQuestionTool(agent.toolName ?? undefined)) {
    return `question ${where}`
  }
  return agent.toolName
    ? `permission prompt (${agentToolLabelOf(agent.toolName)}) ${where}`
    : `permission prompt ${where}`
}

const loggedOutNextOf = (agent: GameAgent): string =>
  `log ${agent.account?.email ?? 'its account'} in again (/login in its pane), or game move ${ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey}`

const limitedNextOf = (agent: GameAgent): string =>
  `game move ${ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey}, or wait for the reset`

// Why (ORCA-746 T6): an unanswered question outlives its acked mail, so the fleet keeps asking for the reply.
export function nextWithQuestionOf(
  agent: GameAgent,
  phase: GameMemberPhase,
  question: GameWaitingMessage | undefined,
  queued: ReadonlySet<string> | undefined,
  now: number
): string {
  if (question && phase !== 'finished') {
    return waitingOnYouNextOf(question)
  }
  if (agent.orphaned && phase !== 'finished') {
    return ORPHANED_NEXT
  }
  const key = ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey
  const background =
    phase === 'working' || phase === 'unknown' ? backgroundWaitNextOf(agent, key, now) : null
  return background ?? phaseNextOf(agent, phase, queued)
}
