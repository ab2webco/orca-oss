import {
  gameHostCpuAndDiskOf,
  gameHostMemoryIsLow,
  type GameHostCapacity
} from './orchestrator-game-host-capacity'
import type { GameGitHubBudget } from './orchestrator-game-github-budget'
import { LOCAL_GAME_HOST } from './orchestrator-game-host-load'
import type { GameProjectItem, GameQueueEntry } from './orchestrator-game-project-work'
import type { GameReview, OrchestratorGameState } from './orchestrator-game-state'
import { teamListActionOf } from './team-panel-list-action'
import type {
  TeamHost,
  TeamMachine,
  TeamMemberCard,
  TeamPrList,
  TeamPrRow,
  TeamQueueEntry,
  TeamSection,
  TeamSectionError,
  TeamStatus
} from './team-panel-model-types'

/** Words a client supplies, since the model holds facts and each client translates. */
export type TeamPrFailureTexts = {
  providerFailed: string
  githubLimit: (minutes: number) => string
}

const HOUR_MS = 60 * 60_000
const LONG_QUEUE_WAIT_MS = HOUR_MS

const STATUS_RANK: Record<TeamStatus, number> = {
  attention: 0,
  failed: 1,
  risk: 2,
  working: 3,
  done: 4,
  idle: 5,
  closed: 6
}

// Why failed first: red outranks amber, and a conflict can wait for the fix a red check needs.
function verdictOf(item: GameProjectItem): Pick<TeamPrRow, 'status' | 'reason'> {
  if (item.status === 'failure') {
    return { status: 'attention', reason: 'checksFailed' }
  }
  if (item.reviewBlock === 'conflict') {
    return { status: 'risk', reason: 'conflict' }
  }
  if (item.reviewBlock === 'draft') {
    return { status: 'idle', reason: 'draft' }
  }
  if (item.status === 'pending') {
    return { status: 'working', reason: 'inReview' }
  }
  if (item.status === 'success') {
    return { status: 'done', reason: 'ready' }
  }
  // Why: GitLab rows carry no CI and a failed read is `none`; neither may read as passing.
  return { status: 'idle', reason: 'checksUnknown' }
}

const REVIEW_BLOCKS: Partial<Record<string, Pick<TeamPrRow, 'status' | 'reason'>>> = {
  findings: { status: 'risk', reason: 'findingsOpen' },
  running: { status: 'working', reason: 'reviewing' },
  unreviewed: { status: 'idle', reason: 'unreviewed' }
}

// Why: green CI is not ready while the shared rule holds the PR for its review or the person (ORCA-1517).
function gatedVerdictOf(
  item: GameProjectItem,
  review: GameReview | null | undefined
): Pick<TeamPrRow, 'status' | 'reason'> {
  const verdict = verdictOf(item)
  const ready = review?.ready
  if (verdict.reason !== 'ready' || !ready) {
    return verdict
  }
  if (ready.verdict === 'owner') {
    return { status: 'working', reason: 'waitsForOwner' }
  }
  return (ready.blockedBy && REVIEW_BLOCKS[ready.blockedBy]) || verdict
}

// Why the host's word: the budget is host-wide, so it explains only a repo the host read on GitHub.
// Absent = an older host, which keeps main's budget-only wording and no provider title (review N1).
function failureOf(
  failedOn: 'github' | 'other' | undefined,
  budget: GameGitHubBudget | undefined,
  texts: TeamPrFailureTexts,
  now: number
): TeamSectionError {
  const spent =
    failedOn === 'other'
      ? undefined
      : [budget?.graphql, budget?.core].find((one) => one?.limit && one.remaining === 0)
  const provider = failedOn === 'github' ? { provider: 'GitHub' } : {}
  return spent
    ? {
        kind: 'error',
        message: texts.githubLimit(Math.max(1, Math.ceil((spent.resetAt * 1000 - now) / 60_000))),
        ...provider,
        limited: true
      }
    : { kind: 'error', message: texts.providerFailed, ...provider }
}

/** Null hides the tab: turned off, or a folder workspace with no remote to review on. */
// Why both optional: only GitHub reads them, and an older host sends neither.
const sizeOf = (review: GameReview | null | undefined): Pick<TeamPrRow, 'diff' | 'repo'> => ({
  ...(review?.diff ? { diff: review.diff } : {}),
  ...(review?.repo ? { repo: review.repo } : {})
})

export function teamPrSectionOf(args: {
  state: OrchestratorGameState
  members: readonly TeamMemberCard[]
  isFolder: boolean
  texts: TeamPrFailureTexts
  now: number
}): TeamSection<TeamPrList> | null {
  const { state, members } = args
  if (args.isFolder || state.panel?.tabs.prs === false) {
    return null
  }
  if (!state.project) {
    return { kind: 'unavailable' }
  }
  const list = state.project.reviews
  if (!list) {
    return failureOf(state.project.reviewsFailedOn, state.githubBudget, args.texts, args.now)
  }
  const reviews = [state.review, ...state.agents.map((agent) => agent.review)]
  const rows = list.items
    .map(
      (item): TeamPrRow => ({
        // Why the id as sent: GitHub says #12 and GitLab !12.
        label: item.id,
        number: Number(item.id.replace(/^\D+/, '')) || 0,
        title: item.title,
        url: item.url,
        memberKey: members.find((one) => one.pr?.url === item.url)?.paneKey ?? null,
        ...gatedVerdictOf(
          item,
          reviews.find((one) => one?.url === item.url)
        ),
        ...sizeOf(reviews.find((one) => one?.url === item.url))
      })
    )
    .map((row, index) => ({ row, index }))
    .sort((a, b) => STATUS_RANK[a.row.status] - STATUS_RANK[b.row.status] || a.index - b.index)
    .map(({ row }) => row)
  return {
    kind: 'ready',
    value: {
      rows,
      total: list.total,
      listUrl: list.url,
      listAction: teamListActionOf(list, state.actions ?? [])
    }
  }
}

function queueEntryOf(
  entry: GameQueueEntry,
  members: readonly TeamMemberCard[],
  now: number
): TeamQueueEntry {
  const waited = entry.since === null ? 0 : now - entry.since
  const stuck = entry.state === 'waiting' && waited >= LONG_QUEUE_WAIT_MS
  return {
    label: entry.id,
    title: entry.title,
    url: entry.url,
    position: entry.position,
    state: entry.state,
    status:
      entry.state === 'failed'
        ? 'attention'
        : entry.state === 'checks'
          ? 'working'
          : stuck
            ? 'risk'
            : 'idle',
    since: entry.since,
    longWaitHours: stuck ? Math.floor(waited / HOUR_MS) : null,
    memberKey: members.find((one) => one.pr?.url === entry.url)?.paneKey ?? null
  }
}

/** Null hides the tab; no queue is unavailable, because an empty one would claim nothing waits. */
export function teamQueueSectionOf(args: {
  state: OrchestratorGameState
  members: readonly TeamMemberCard[]
  isFolder: boolean
  texts: TeamPrFailureTexts
  now: number
}): TeamSection<TeamQueueEntry[]> | null {
  const { state, members, now } = args
  // Why not tabs.queue: V30 draws the queue whenever there is one (ORCA-1112).
  if (args.isFolder) {
    return null
  }
  const queue = state.project?.queue
  if (!queue) {
    return { kind: 'unavailable' }
  }
  if (!queue.entries) {
    // Why GitHub: the host reads a merge queue only from a GitHub repo.
    return failureOf('github', state.githubBudget, args.texts, now)
  }
  return { kind: 'ready', value: queue.entries.map((one) => queueEntryOf(one, members, now)) }
}

function hostOf(one: GameHostCapacity, members: readonly TeamMemberCard[]): TeamHost {
  if (one.host === 'local') {
    return { kind: 'local' }
  }
  const known = members.find((card) => card.host.kind === 'remote' && card.host.name === one.host)
  return {
    kind: 'remote',
    name: one.host,
    environmentId: known?.host.kind === 'remote' ? known.host.environmentId : null,
    reachable: one.status === 'ok'
  }
}

// Why ready for local: the lead runs here, so its own repo is registered here.
function launchOf(one: GameHostCapacity): TeamMachine['launch'] {
  if (one.host === LOCAL_GAME_HOST) {
    return { kind: 'ready' }
  }
  const launch = one.launch
  // Why each kind checked: a newer host may publish one this client does not know.
  switch (launch?.kind) {
    case 'ready':
    case 'unanswered':
      return { kind: launch.kind }
    case 'unregistered':
      return { kind: 'unregistered', project: launch.project, reason: launch.reason }
    case 'refused':
      return { kind: 'refused', reason: launch.reason }
    case undefined:
      return { kind: 'unknown' }
  }
  return { kind: 'unknown' }
}

const LAUNCH_STATUS: Record<TeamMachine['launch']['kind'], TeamStatus> = {
  ready: 'idle',
  unregistered: 'closed',
  refused: 'closed',
  unanswered: 'attention',
  unknown: 'idle'
}

function machineOf(one: GameHostCapacity, members: readonly TeamMemberCard[]): TeamMachine {
  const launch = launchOf(one)
  const base = { host: hostOf(one, members), running: one.running, cap: one.cap ?? null, launch }
  if (one.status === 'unreachable') {
    // Why checked: an older or newer host may publish anything there, and a wrong time is worse than none.
    const lastSeenAt = Number.isFinite(one.lastSeenAt) ? (one.lastSeenAt as number) : null
    return { ...base, status: 'attention', reading: { kind: 'unreachable', lastSeenAt } }
  }
  // Why launch before memory: a host that cannot take a member has no memory to warn about.
  const status: TeamStatus =
    one.running === 0 && launch.kind !== 'ready'
      ? LAUNCH_STATUS[launch.kind]
      : gameHostMemoryIsLow(one)
        ? 'risk'
        : one.running > 0
          ? 'working'
          : 'idle'
  return {
    ...base,
    status,
    reading: {
      kind: 'ok',
      cpuCoreCount: one.cpuCoreCount,
      totalMemory: one.totalMemory,
      availableMemory: one.availableMemory,
      ...(one.availableMemoryUnknown ? { availableMemoryUnknown: true as const } : {}),
      loadAverage1m: one.loadAverage1m,
      ...gameHostCpuAndDiskOf(one),
      ...(one.advisor ? { advisor: one.advisor } : {})
    }
  }
}

/** Null hides the tab; a lead with no paired host reads this machine alone, an older host unavailable. */
export function teamMachinesSectionOf(args: {
  state: OrchestratorGameState
  members: readonly TeamMemberCard[]
}): TeamSection<TeamMachine[]> | null {
  const { state, members } = args
  if (state.panel?.tabs.machines === false) {
    return null
  }
  const hosts = state.hostCapacity ?? (state.localHost ? [state.localHost] : null)
  if (hosts) {
    return { kind: 'ready', value: hosts.map((one) => machineOf(one, members)) }
  }
  return state.hosts ? { kind: 'ready', value: [] } : { kind: 'unavailable' }
}
