import type { AgentStatusState } from './agent-status-types'
import type { CheckStatus, PRReviewDecision } from './github/pull-request-types'
import type { HostedReviewProvider, HostedReviewState } from './hosted-review'
import type { GameMergeReady, GameReviewGate } from './orchestrator-game-review-gate'
import type { GameRedCheckSummary } from './orchestrator-game-red-check'
import { gameReviewCiOf } from './orchestrator-game-review-ci'
import type { OrchestratorGameConfig, OrchestratorGameSource } from './orchestrator-game-config'
import type { OrchestratorGameViewId, OrchestratorGameViewScope } from './orchestrator-game-view'
import type { GameAction } from './orchestrator-game-actions'
import type { GameLeadPeersState, OrchestratorGameLeadState } from './orchestrator-game-lead'
import type { GameLeadCompactions } from './orchestrator-game-lead-compactions'
import type { GameHostCapacity } from './orchestrator-game-host-capacity'
import type { GameHostCap } from './orchestrator-game-host-load'
import type { GameRewardWeights, GameTeamXp } from './orchestrator-game-reward-weights'
import type { OrchestratorGamePublishedPanel } from './orchestrator-game-panel'
import type { GameProjectWork } from './orchestrator-game-project-work'
import type { GameMerge } from './orchestrator-game-events'
import type { GameArcadeCredits } from './orchestrator-game-arcade-credits'
import type { OrchestratorGameSceneExtension } from './orchestrator-game-scene'
import type { RuntimeWorktreeAgentRow } from './runtime-types'
import type { GameStop } from './orchestrator-game-stop-state'
import type { StatusColorTheme, StatusColorTone } from './status-colors'
import type { GameInboxSummary } from './orchestrator-game-inbox'
import type { GameGitHubBudget } from './orchestrator-game-github-budget'
import type { GameMetricsSummary } from './orchestrator-game-metrics-summary'
import type { GameRemoteHost } from './orchestrator-game-remote-host'
import type { GameMemberAdvisor } from './orchestrator-game-member-advisor'
import type { GameMemberSteward } from './orchestrator-game-member-steward'
import type { GameAgentSubagent } from './orchestrator-game-subagents'
import type { SupportedUiLocale } from './ui-locale'
import type { GameMemberLaunch } from './orchestrator-game-member-launch'
import { gameToolInputOf } from './orchestrator-game-tool-input'
import type { GameSavedMembersState } from './orchestrator-game-saved-members-state'
import type { WorkerReportClaims } from './worker-report-claims'

export type GameStatusGroup =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'review'
  | 'done'
  | 'cancelled'
  | 'unknown'

/** The latest id an agent's MCP calls mentioned that a rule turned into a link. */
export type GameActivity = {
  name: string
  id: string
  url: string
  at: number
  /** True between the tool's PreToolUse and PostToolUse. */
  running: boolean
}

export type GameAgent = {
  paneKey: string
  displayName: string | null
  agentType: string | null
  state: 'working' | 'waiting' | 'idle' | 'done'
  toolName: string | null
  /** A one-line preview of the tool's input; absent when none or from an older host. */
  toolInput?: string
  isLeader: boolean
  /** Optional on the wire: older hosts send none, and a pane with no terminal gets none. */
  terminalHandle?: string
  /** Optional on the wire: older hosts send none, and an agent no rule matched gets none. */
  activity?: GameActivity
  /** A session the lead launched through `orca orchestration`, which reports to it. */
  isMember?: boolean
  /** The member's own worktree, when it is not the lead's. */
  worktree?: GameMemberWorktree
  /** The member worktree's own review and ticket; the lead's worktree's are the state's. */
  review?: GameReview
  workItem?: GameWorkItem
  /** The managed account a member's agent runs on; absent when Orca cannot tell or from an older host. */
  account?: GameMemberAccount
  /** Runs on the host's global login, which Orca cannot move or refresh (ORCA-809); absent from an older host. */
  globalLogin?: true
  /** Set while a member is stopped by its account's usage limit, or `loggedOut` (ORCA-907); absent from an older host. */
  limit?: { resetsAt: number | null; spend?: true; loggedOut?: true }
  /** What Jev in this pane (a member's or the lead's) has it on; absent without Jev there or from an older host. */
  advisor?: GameMemberAdvisor
  /** A member's Orca steward (ORCA-1242): its pick, plan and latest decisions; absent from an older host. */
  steward?: GameMemberSteward
  /** Its live subagents, oldest first (ORCA-1012); absent with none or from an older host. */
  subagents?: GameAgentSubagent[]
  /** The model and effort Orca dispatched the member on; absent when it chose neither or from an older host. */
  launch?: GameMemberLaunch
  /** Its settled worker_done's measured count and unproven claims (ORCA-1597); absent before one or from an older host. */
  reportClaims?: WorkerReportClaims
  /** When the host last saw the member's terminal work (ORCA-746); absent when unknown or from an older host. */
  lastActivityAt?: string
  /** When the member's current agent state began, on its host's clock (ms); absent from an older host. */
  stateSince?: number
  /** When its host last got a hook event from the member's pane (ms, host clock); absent from an older host (ORCA-1395). */
  hookAt?: number
  /** Its hook row came back from disk and no hook confirmed it since, so `state` reads idle unproven (ORCA-1395). */
  restored?: true
  /** Its turn ended and only a background shell or cron keeps it `working`, so it sits at its prompt since `hookAt` (ORCA-1618); absent from an older host. */
  backgroundWait?: true
  /** The handle `orca terminal wake` takes while a restart left this local member's pane asleep (ORCA-1395). */
  asleepHandle?: string
  /** Failed for silence yet still working, not reopened because something replaced it (ORCA-658). */
  orphaned?: true
  /** A member running on a paired remote host; `stateKnown` is false while that host does not answer (ORCA-824). */
  remote?: GameRemoteHost
  /** A session no `game launch` started: listed and stopped by name, never acted on in bulk (ORCA-914). */
  found?: true
}

export type GameMemberAccount = { provider: 'claude' | 'codex'; id: string; email: string }

export type GameMemberWorktree = { id: string; branch: string; displayName: string }

export type GameReviewVerdict = 'approved' | 'changes_requested' | 'review_required'

const GAME_REVIEW_MERGE_STATES = [
  'clean',
  'blocked',
  'behind',
  'dirty',
  'unstable',
  'has_hooks',
  'draft',
  'unknown'
] as const

export type GameReviewMergeState = (typeof GAME_REVIEW_MERGE_STATES)[number]

const gameReviewMergeStateOf = (status: string): GameReviewMergeState =>
  GAME_REVIEW_MERGE_STATES.find((one) => one === status.toLowerCase()) ?? 'unknown'

export type GameReview = {
  provider: Exclude<HostedReviewProvider, 'unsupported'>
  number: number
  title: string
  url: string
  state: HostedReviewState
  ci: CheckStatus | 'none'
  /** CI on the head that has not reported yet, by name; while any waits, ci is never success (ORCA-1553). */
  ciWaiting?: string[]
  /** The host's review decision; absent without one (GitLab) or from an older host (ORCA-686). */
  verdict?: GameReviewVerdict
  /** GitHub's merge state; only `clean` is mergeable. Not folded into ci: two accessory checks read green while verify never ran (ORCA-1103). */
  mergeState?: GameReviewMergeState
  /** CI per pushed head, oldest first; these three are read together, GitHub only. */
  ciHistory?: GameReviewHeadCi[]
  /** Review comment threads on the PR. */
  commentCount?: number
  /** Times the PR was reopened. */
  reopenCount?: number
  /** Set once merged with every fact read: no red head, CI green, nothing to fix, never reopened. */
  perfectMerge?: boolean
  /** The PR's current head, which a reviewer's verdict must match; absent when the host sent none. */
  headSha?: string
  /** The independent reviewer's verdict at that head; only a lead's state has it (ORCA-1515). */
  gate?: GameReviewGate
  /** Whether an open PR may merge under the project's policy; only a lead's state has it (ORCA-1517). */
  ready?: GameMergeReady
  /** `game red-check`'s result from CI at this head; only a lead's state has it (ORCA-1596). */
  redCheck?: GameRedCheckSummary
  /** Lines added and removed and files changed; GitHub only, absent from older hosts (ORCA-1702). */
  diff?: { additions: number; deletions: number; files: number }
  /** `owner/name` of the repository the PR is in; GitHub only (ORCA-1702). */
  repo?: string
}

export type GameReviewHeadCi = { headSha: string; ci: CheckStatus }

type GameReviewFacts = Pick<Required<GameReview>, 'ciHistory' | 'commentCount' | 'reopenCount'>

// Why: the lead merges only after checking acceptance, so a merge stands for "acceptance met".
const isPerfectMerge = (review: GameReview, facts: GameReviewFacts): boolean =>
  review.ci === 'success' &&
  review.verdict !== 'changes_requested' &&
  facts.commentCount === 0 &&
  facts.reopenCount === 0 &&
  facts.ciHistory.every((head) => head.ci !== 'failure')

const REVIEW_VERDICT: Record<PRReviewDecision, GameReviewVerdict> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  REVIEW_REQUIRED: 'review_required'
}

export type GameWorkItem = {
  provider: 'plane' | 'jira' | 'linear' | 'github' | 'gitlab'
  identifier: string
  title: string
  url: string
  status: string
  statusGroup: GameStatusGroup
}

export type GameLinkKind = 'review' | 'ci' | 'workItem' | 'project' | 'activity'

export type GameLinkTone = 'neutral' | 'pending' | 'success' | 'danger'

/** A clickable integration of the worktree; `url` is always http(s). */
export type GameLink = {
  id: string
  kind: GameLinkKind
  provider: string
  label: string
  url: string
  status?: string
  tone?: GameLinkTone
}

type GameStateBase = GameLeadPeersState & GameSavedMembersState

/** A network source a state read showed from its last answer because it did not answer in time (ORCA-708). */
export type GameStaleSource = 'review' | 'workItem' | 'project' | 'members'

export type OrchestratorGameState = GameStateBase & {
  /** `sceneTheme` is published only while the project pins one; absent, scenes rotate by day. */
  config: OrchestratorGameConfig & { sceneTheme?: string }
  sources: Record<keyof OrchestratorGameConfig, OrchestratorGameSource>
  warnings: string[]
  /** The sources shown from their last answer, when any; absent from an older host. */
  staleSources?: GameStaleSource[]
  worktree: {
    id: string
    path: string
    branch: string
    displayName: string
    /** A folder with no git, where members run in the folder itself; absent from an older host. */
    folder?: true
  } | null
  agents: GameAgent[]
  review: GameReview | null
  workItem: GameWorkItem | null
  /** The scopes `orca game view` can store a view in for this pane; absent from an older host. */
  viewScopes?: OrchestratorGameViewScope[]
  /** The view this host's resources suggest; absent from an older host or with no reading. */
  suggestedView?: OrchestratorGameViewId
  /** Optional on the wire: a host older than plugin scenes sends none. */
  extensions?: { scenes: OrchestratorGameSceneExtension[] }
  /** Optional on the wire: a host older than game links sends none. */
  links?: GameLink[]
  /** The calling pane's own activity; optional on the wire like `links`. */
  activity?: GameActivity
  /** My open PRs and tickets across the project; absent with the tracker off or from an older host. */
  project?: GameProjectWork
  /** The native panel's resolved look and tabs; absent from an older host. */
  panel?: OrchestratorGamePublishedPanel
  /** The project's buttons, filled for this worktree; absent when it declares none. */
  actions?: GameAction[]
  /** How this project's lead orchestrates; absent from an older host. */
  lead?: OrchestratorGameLeadState
  /** Each host's member cap, local first, which `lead.cap` sums; only for a lead, absent from an older host (ORCA-888). */
  hosts?: GameHostCap[]
  /** XP per reward after every layer; absent from an older host, whose mod uses the baseline. */
  rewardWeights?: GameRewardWeights
  /** The team's XP, characters plus the rewards the mod toasted; only for a lead, absent from an older host. */
  teamXp?: GameTeamXp
  /** Whether the calling pane leads or was launched by a lead; absent from an older host. */
  role?: 'lead' | 'member'
  /** The project's live lead when it is another pane; absent when this pane is it, or none is live. */
  leadElsewhere?: { handle: string }
  /** The managed account the lead's own agent runs on; absent when Orca cannot tell or from an older host. */
  leadAccount?: GameMemberAccount
  /** The lead conversation's compactions its host counted; null when it counted none, never 0 (ORCA-1338). */
  leadCompactions?: GameLeadCompactions | null
  /** The project's persistent STOP, null when clear; absent from a host older than it. */
  stopped?: GameStop | null
  /** The lead's inbox first, then each ticket's, with unread counts; only for the lead, absent from an older host. */
  inboxes?: GameInboxSummary[]
  /** Questions the lead asked the person (`game ask-owner`) still unanswered; only for the lead, absent from an older host. */
  openOwnerQuestions?: number
  /** Agents the lead dropped from its fleet, which `orca game adopt` brings back; only for the lead, when any (ORCA-943). */
  droppedAgents?: GameAgent[]
  /** github.com's budget and Orca's share of it; absent when it cannot be read or from an older host. */
  githubBudget?: GameGitHubBudget
  /** The project's delivery numbers, refreshed at most once a minute; only for the lead, absent from an older host. */
  metrics?: GameMetricsSummary
  /** This Orca and each paired host: members, cores, free memory, load; only for a lead with a saved environment (ORCA-841). */
  hostCapacity?: GameHostCapacity[]
  /** This Orca alone, for a lead with no saved environment, so the panel still shows it; absent from an older host. */
  localHost?: GameHostCapacity
  /** Orca's UI language now, so a running pane follows a change; absent from an older host. */
  locale?: SupportedUiLocale
  /** Orca's light or dark look, for the agent terminal's colours; absent where the host cannot tell. */
  appearance?: 'dark' | 'light'
  /** The person's status colours in both themes, for the agent terminal's colours; absent from an older host. */
  statusColors?: Record<StatusColorTheme, Record<StatusColorTone, string>>
  /** The lead's name for the session, as its Team card and headings show it; absent from an older host. */
  leadName?: string
  /** The members' latest recorded merges, oldest first; only for the lead, absent from an older host. */
  merges?: GameMerge[]
  /** The project's saved arcade plays; only for the lead, absent from an older host. */
  arcade?: GameArcadeCredits
}

const AGENT_STATES: Record<AgentStatusState, GameAgent['state']> = {
  working: 'working',
  blocked: 'waiting',
  waiting: 'waiting',
  done: 'done'
}

export const gameAgentStateOf = (state: AgentStatusState): GameAgent['state'] =>
  AGENT_STATES[state] ?? 'idle'

export function gameAgentOf(
  row: Pick<
    RuntimeWorktreeAgentRow,
    'paneKey' | 'state' | 'agentType' | 'displayName' | 'taskTitle' | 'toolName'
  > &
    Partial<Pick<RuntimeWorktreeAgentRow, 'toolInput' | 'restoredUnconfirmed'>>,
  leaderPaneKey: string | null,
  terminalHandle: string | null = null
): GameAgent {
  // Why (ORCA-1130): a row restored from disk may describe a turn that ended while Orca was down.
  // A prompt waiting on the person is kept: nobody could answer it then, so it still waits and must
  // not read idle while its host counts it waiting (ORCA-1783).
  const state = gameAgentStateOf(row.state)
  const unconfirmed = row.restoredUnconfirmed === true && state !== 'waiting'
  const toolInput = unconfirmed ? null : gameToolInputOf(row.toolInput)
  return {
    paneKey: row.paneKey,
    displayName: row.displayName ?? row.taskTitle,
    agentType: row.agentType,
    state: unconfirmed ? 'idle' : state,
    toolName: unconfirmed ? null : row.toolName,
    ...(toolInput ? { toolInput } : {}),
    isLeader: row.paneKey === leaderPaneKey,
    ...(terminalHandle ? { terminalHandle } : {})
  }
}

export function gameReviewOf(
  review: {
    provider: HostedReviewProvider
    number: number
    title: string
    url: string
    state: HostedReviewState
    status: CheckStatus
    reviewDecision?: PRReviewDecision | null
    mergeStateStatus?: string | null
    headSha?: string
    ciHistory?: readonly GameReviewHeadCi[]
    commentCount?: number
    reopenCount?: number
    ciWaiting?: readonly string[]
    additions?: number
    deletions?: number
    changedFiles?: number
    githubRepository?: { owner: string; repo: string }
  } | null
): GameReview | null {
  if (!review || review.provider === 'unsupported') {
    return null
  }
  const out: GameReview = {
    provider: review.provider,
    number: review.number,
    title: review.title,
    url: review.url,
    state: review.state,
    ...gameReviewCiOf(review.status, review.ciWaiting),
    ...(review.reviewDecision ? { verdict: REVIEW_VERDICT[review.reviewDecision] } : {}),
    ...(review.mergeStateStatus
      ? { mergeState: gameReviewMergeStateOf(review.mergeStateStatus) }
      : {}),
    ...(review.headSha ? { headSha: review.headSha } : {}),
    ...(review.additions !== undefined &&
    review.deletions !== undefined &&
    review.changedFiles !== undefined
      ? {
          diff: {
            additions: review.additions,
            deletions: review.deletions,
            files: review.changedFiles
          }
        }
      : {}),
    ...(review.githubRepository
      ? { repo: `${review.githubRepository.owner}/${review.githubRepository.repo}` }
      : {})
  }
  const { ciHistory, commentCount, reopenCount } = review
  if (ciHistory === undefined || commentCount === undefined || reopenCount === undefined) {
    return out
  }
  const facts = { ciHistory: [...ciHistory], commentCount, reopenCount }
  return {
    ...out,
    ...facts,
    ...(review.state === 'merged' ? { perfectMerge: isPerfectMerge(out, facts) } : {})
  }
}
