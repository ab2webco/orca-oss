import {
  gameAgentOf,
  gameReviewOf,
  type GameActivity,
  type GameAgent,
  type GameMemberAccount,
  type GameMemberWorktree,
  type GameStatusGroup,
  type GameWorkItem
} from '../../shared/orchestrator-game-state'
import { statusGroupOfName } from '../../shared/orchestrator-game-status-group'
import {
  gameMemberStateOf,
  type GameMemberLimit
} from '../../shared/orchestrator-game-member-limit'
import type { GameMemberAdvisor } from '../../shared/orchestrator-game-member-advisor'
import type { GameMemberSteward } from '../../shared/orchestrator-game-member-steward'
import type { GameMemberLaunch } from '../../shared/orchestrator-game-member-launch'
import type { GameAgentSubagent } from '../../shared/orchestrator-game-subagents'
import type { RuntimeWorktreeAgentRow } from '../../shared/runtime-types'
import type { WorkspaceLinkedItem } from '../../shared/worktree/types'
import type { WorkerReportClaims } from '../../shared/worker-report-claims'
import { screenCheckedAgentOf, type GameScreenStateOf } from './orchestrator-game-screen-state'

export type GameAgentRow = Pick<
  RuntimeWorktreeAgentRow,
  | 'paneKey'
  | 'state'
  | 'agentType'
  | 'displayName'
  | 'taskTitle'
  | 'toolName'
  | 'lastActivityAt'
  | 'orphaned'
> &
  Partial<
    Pick<
      RuntimeWorktreeAgentRow,
      'toolInput' | 'restoredUnconfirmed' | 'updatedAt' | 'backgroundOnly'
    >
  > & {
    parentPaneKey?: string | null
    stateStartedAt?: number
  }

/** The account a member's agent runs on, read from its live pane and its worktree's pin. */
export type GameMemberAccountOf = (member: {
  paneKey: string
  agentType: string | null
  worktreeId: string | null
}) => GameMemberAccount | null

/** Whether a member runs on the host's global login instead of a managed account. */
export type GameMemberGlobalLoginOf = (member: {
  paneKey: string
  agentType: string | null
  worktreeId: string | null
}) => boolean

/** Whether a stopped member hit its account's usage limit; read only for members. */
export type GameMemberLimitOf = (member: {
  paneKey: string
  agentType: string | null
  state: GameAgent['state']
  account: GameMemberAccount | null
}) => Promise<GameMemberLimit | null>

export type ReadLinkedStatus = (
  linked: WorkspaceLinkedItem
) => Promise<{ name: string; group?: GameStatusGroup } | null>

/** A member worktree's own review and linked ticket, as the lead's are read. */
export type GameMemberWork = {
  review: Parameters<typeof gameReviewOf>[0]
  linkedWorkItem: WorkspaceLinkedItem | null | undefined
}

// Why: a tracker that is offline or unauthenticated must cost the game its badge, never the whole state.
export const settle = <T>(read: () => Promise<T | null>): Promise<T | null> =>
  read().catch(() => null)

export function linkedItemOf(linked: WorkspaceLinkedItem | null | undefined): GameWorkItem | null {
  if (!linked || linked.type !== 'issue') {
    return null
  }
  const identifier =
    linked.jiraIdentifier ??
    linked.linearIdentifier ??
    linked.planeIdentifier ??
    `#${linked.number}`
  return {
    provider: linked.provider,
    identifier,
    title: linked.title,
    url: linked.url,
    status: '',
    statusGroup: 'unknown'
  }
}

/** The linked ticket with its live status, or without one when its tracker does not answer. */
export async function liveLinkedItemOf(
  linked: WorkspaceLinkedItem | null | undefined,
  readLinkedStatus: ReadLinkedStatus | undefined
): Promise<GameWorkItem | null> {
  const item = linkedItemOf(linked)
  const live =
    item && linked && readLinkedStatus ? await settle(() => readLinkedStatus(linked)) : null
  return item && live
    ? { ...item, status: live.name, statusGroup: live.group ?? statusGroupOfName(live.name) }
    : item
}

/** The calling Team plus every session the lead launched, with each member's own PR and ticket. */
export async function gameFleetOf(args: {
  agents: readonly GameAgentRow[]
  members: readonly { row: GameAgentRow; worktree: GameMemberWorktree }[]
  /** Other sessions on this machine, which no `game launch` started (ORCA-914). */
  found?: readonly { row: GameAgentRow; worktree: GameMemberWorktree }[]
  leaderPaneKey: string | null
  teamHandles: ReadonlySet<string> | null | undefined
  terminalHandleOf: ((paneKey: string) => string | null) | undefined
  activityOf: (paneKey: string) => GameActivity | null
  readMemberWork: ((worktreeId: string) => Promise<GameMemberWork | null>) | undefined
  readLinkedStatus: ReadLinkedStatus | undefined
  accountOf?: GameMemberAccountOf
  globalLoginOf?: GameMemberGlobalLoginOf
  limitOf?: GameMemberLimitOf
  screenStateOf?: GameScreenStateOf
  /** What a pane's own Jev last reported; read only for the lead and members. */
  advisorOf?: (paneKey: string) => GameMemberAdvisor | null
  /** What a member pane's Orca steward last reported (ORCA-1242); read only for members. */
  stewardOf?: (paneKey: string) => GameMemberSteward | null
  /** The model and effort Orca dispatched a member on; read only for members. */
  launchOf?: (paneKey: string) => GameMemberLaunch | null
  /** The model and effort the lead's own session serves; read only for the lead. */
  leadSessionModelOf?: (paneKey: string) => GameMemberLaunch | null
  reportClaimsOf?: (paneKey: string) => WorkerReportClaims | null
  /** A pane's live subagents (ORCA-1012); read only for the lead and members. */
  subagentsOf?: (paneKey: string) => GameAgentSubagent[] | null
  /** The lead's worktree, where a member without one of its own runs. */
  leadWorktreeId?: string | null
  /** The wake handle of a member pane a restart left asleep; null when it is awake. */
  asleepHandleOf?: (member: { paneKey: string; worktreeId: string | null }) => string | null
}): Promise<GameAgent[]> {
  const { leaderPaneKey, teamHandles } = args
  const isMemberRow = (row: GameAgentRow): boolean =>
    leaderPaneKey !== null && row.parentPaneKey === leaderPaneKey
  // Why: a member reports to this lead wherever it runs; another lead's member is never ours.
  const rows = teamHandles
    ? args.agents.filter((row) => {
        const handle = args.terminalHandleOf?.(row.paneKey)
        return (
          isMemberRow(row) || (handle !== null && handle !== undefined && teamHandles.has(handle))
        )
      })
    : // Why the caller's own row: a member pane has a parent, and its band names it from this row.
      args.agents.filter(
        (row) => !row.parentPaneKey || isMemberRow(row) || row.paneKey === leaderPaneKey
      )
  const listed = new Set([
    ...rows.map((row) => row.paneKey),
    ...(leaderPaneKey ? [leaderPaneKey] : [])
  ])
  const launched = args.members.filter((one) => !listed.has(one.row.paneKey))
  for (const one of launched) {
    listed.add(one.row.paneKey)
  }
  const sourced = [
    ...rows.map((row) => ({ row, worktree: undefined, found: false })),
    ...launched.map((one) => ({ ...one, found: false })),
    ...(args.found ?? [])
      .filter((one) => !listed.has(one.row.paneKey))
      .map((one) => ({ ...one, found: true }))
  ]
  const readMemberWork = args.readMemberWork
  return await Promise.all(
    sourced.map(async ({ row, worktree, found }) => {
      const work =
        worktree && readMemberWork ? await settle(() => readMemberWork(worktree.id)) : null
      const review = work ? gameReviewOf(work.review) : null
      const workItem = work
        ? await liveLinkedItemOf(work.linkedWorkItem, args.readLinkedStatus)
        : null
      const activity = args.activityOf(row.paneKey)
      const isMember = isMemberRow(row) || worktree !== undefined
      const seat = {
        paneKey: row.paneKey,
        agentType: row.agentType,
        worktreeId: worktree?.id ?? args.leadWorktreeId ?? null
      }
      const account = isMember ? (args.accountOf?.(seat) ?? null) : null
      const globalLogin = isMember && account === null && args.globalLoginOf?.(seat) === true
      const agent = await screenCheckedAgentOf(
        gameAgentOf(row, leaderPaneKey, args.terminalHandleOf?.(row.paneKey) ?? null),
        isMember || row.paneKey === leaderPaneKey ? args.screenStateOf : undefined
      )
      const limitOf = args.limitOf
      const limit =
        isMember && limitOf
          ? await settle(() =>
              limitOf({
                paneKey: row.paneKey,
                agentType: row.agentType,
                state: agent.state,
                account
              })
            )
          : null
      const teamPane = isMember || row.paneKey === leaderPaneKey
      const advisor = teamPane ? (args.advisorOf?.(row.paneKey) ?? null) : null
      const subagents = teamPane ? (args.subagentsOf?.(row.paneKey) ?? null) : null
      // Why the lead's own session: its card names only what its terminal really runs (ORCA-1783).
      const launch = isMember
        ? (args.launchOf?.(row.paneKey) ?? null)
        : row.paneKey === leaderPaneKey
          ? (args.leadSessionModelOf?.(row.paneKey) ?? null)
          : null
      const reportClaims = isMember ? (args.reportClaimsOf?.(row.paneKey) ?? null) : null
      // Why the lead too: its steward moves effort between watching, reviewing and deciding (ORCA-1606).
      const steward = teamPane ? (args.stewardOf?.(row.paneKey) ?? null) : null
      const asleepHandle = isMember ? (args.asleepHandleOf?.(seat) ?? null) : null
      return {
        ...agent,
        state: gameMemberStateOf(agent.state, limit),
        // Why the worktree's name: outside a dispatch a row has no task title to show.
        ...(found ? { displayName: agent.displayName ?? worktree?.displayName ?? null } : {}),
        ...(isMember ? { isMember: true } : {}),
        ...(found ? { found: true as const } : {}),
        ...(worktree ? { worktree } : {}),
        ...(review ? { review } : {}),
        ...(workItem ? { workItem } : {}),
        ...(activity ? { activity } : {}),
        ...(account ? { account } : {}),
        ...(globalLogin ? { globalLogin: true as const } : {}),
        ...(limit ? { limit } : {}),
        ...(advisor ? { advisor } : {}),
        ...(steward ? { steward } : {}),
        ...(subagents ? { subagents } : {}),
        ...(launch ? { launch } : {}),
        ...(reportClaims ? { reportClaims } : {}),
        ...(isMember && row.lastActivityAt ? { lastActivityAt: row.lastActivityAt } : {}),
        ...(isMember && row.stateStartedAt && !row.restoredUnconfirmed
          ? { stateSince: row.stateStartedAt }
          : {}),
        ...(isMember && row.orphaned ? { orphaned: true as const } : {}),
        ...(isMember && row.updatedAt !== undefined ? { hookAt: row.updatedAt } : {}),
        ...(isMember && row.restoredUnconfirmed ? { restored: true as const } : {}),
        ...(isMember && row.backgroundOnly && agent.state === 'working'
          ? { backgroundWait: true as const }
          : {}),
        ...(asleepHandle ? { asleepHandle } : {})
      }
    })
  )
}

/**
 * The lead's pane as an idle leader when it has no agent row. Why idle: any prompt fires a hook, so a
 * pane that reported nothing since it started has done no work (ORCA-1130).
 */
export function withIdleLeader(
  agents: GameAgent[],
  leaderPaneKey: string | null,
  terminalHandleOf: ((paneKey: string) => string | null) | undefined
): GameAgent[] {
  if (!leaderPaneKey || agents.some((one) => one.paneKey === leaderPaneKey)) {
    return agents
  }
  const terminalHandle = terminalHandleOf?.(leaderPaneKey) ?? null
  const leader: GameAgent = {
    paneKey: leaderPaneKey,
    displayName: null,
    agentType: null,
    state: 'idle',
    toolName: null,
    isLeader: true,
    ...(terminalHandle ? { terminalHandle } : {})
  }
  return [leader, ...agents]
}
