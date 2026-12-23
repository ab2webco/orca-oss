import type Database from '../sqlite/sync-database'
import type { RemoteMemberAgent } from '../../shared/orchestrator-game-remote-agent'
import { remoteGameAccountIdOf } from '../../shared/orchestrator-game-account-usage'
import { gameReviewOf, type GameAgent } from '../../shared/orchestrator-game-state'
import {
  gameMemberLaunchOf,
  type GameMemberLaunch
} from '../../shared/orchestrator-game-member-launch'
import type { RuntimeTerminalLiveness } from '../../shared/runtime-types'
import { chosenLaunchSelectionOf, type OrchestrationDb } from './orchestration/db'
import { repoOf } from './orchestrator-game-dispatch-start-repo'
import { remoteMemberReadingOf } from './orchestrator-game-remote-member-state'
import { workerReportClaimsOf } from '../../shared/worker-report-claims'
import { gameHostReadErrorOf } from './orchestrator-game-host-answer-gate'
import { withHostAnswered } from './orchestrator-game-remote-host-answered'

/** A member the lead's Run placed on a paired host with `worker-start --on`, as the home database records it. */
export type RemoteGameMemberSource = {
  dispatchId: string
  taskTitle: string | null
  hostName: string
  environmentId: string
  remoteTerminalHandle: string | null
  remoteWorktreeId: string | null
  stage: string | null
  lastActivityAt: string | null
  createdAt: string
  finished: boolean
  startFailed?: boolean
  /** Why its start failed, as the home recorded it (ORCA-1398). */
  startError?: string | null
  starting?: boolean // Its worker start has not finished (ORCA-1263).
  undeliveredSince?: string | null // Oldest lead mail its host has not taken (ORCA-1301).
  undeliveredReason?: string // Why the last hand-over of that mail failed (ORCA-1439).
  /** The home Run completed the member's task. */
  ticketDone: boolean
  /** Launched by a lead that no longer leads it (ORCA-793). */
  earlierLead: boolean
  /** The model and effort the lead chose at `worker-start --on`; null when it chose neither (ORCA-933). */
  launch: GameMemberLaunch | null
  /** The `--repo` selector it was started in; null in the lead's own repo (ORCA-1170). */
  repo?: string | null
  /** Its task's result once the dispatch settled, which carries the relayed worker_done envelope (ORCA-1597). */
  taskResult?: string | null
}

/** What the host's own federationShow reports about the member's terminal. */
export type RemoteGameMemberShow = {
  branch: string
  title: string | null
  liveness: RuntimeTerminalLiveness
  /** The host's hook reading of the agent; absent from an older host (ORCA-837). */
  agent?: RemoteMemberAgent | null
  /** A host restart slept its pane, which `game.memberWake` wakes (ORCA-915). */
  asleep?: true
}

type RemoteMemberReads = {
  /** Null when the host answers without the member's terminal; rejects when it does not answer. */
  showOf: (source: RemoteGameMemberSource) => Promise<RemoteGameMemberShow | null>
  /** `repo` is the member's `--repo` selector; absent reads the lead's repo. */
  reviewOf: (
    branch: string,
    repo?: string | null
  ) => Promise<Parameters<typeof gameReviewOf>[0] | null>
  /** Hosts another read of this pass heard from, besides these members' shows (ORCA-1741). */
  answeringHosts?: () => Promise<ReadonlySet<string>>
}

const SOURCE_COLUMNS = `f.dispatch_id AS dispatchId, t.task_title AS taskTitle,
              f.environment_name AS hostName, f.environment_id AS environmentId,
              f.remote_terminal_handle AS remoteTerminalHandle,
              f.remote_worktree_id AS remoteWorktreeId, w.stage AS stage,
              COALESCE(d.last_activity_at, d.last_heartbeat_at) AS lastActivityAt,
              d.created_at AS createdAt,
              d.status NOT IN ('pending', 'dispatched') AS finished,
              COALESCE(w.state, '') = 'failed' AND COALESCE(w.stage, '') <> 'settled' AS startFailed,
              w.last_error AS startError,
              COALESCE(w.state, '') = 'starting' AS starting,
              (SELECT strftime('%Y-%m-%dT%H:%M:%SZ', MIN(i.created_at)) FROM federation_relay_items i
                WHERE i.dispatch_id = f.dispatch_id AND i.direction = 'to_worker'
                  AND i.acked_at IS NULL) AS undeliveredSince,
              COALESCE(t.status, '') = 'completed' AS ticketDone,
              CASE WHEN d.status IN ('completed', 'failed') THEN t.result END AS taskResult,
              w.start_options AS startOptions`

const SOURCE_JOINS = `FROM federated_dispatches f
         JOIN dispatch_contexts d ON d.id = f.dispatch_id
         JOIN runs r ON r.id = d.run_id
         LEFT JOIN tasks t ON t.id = d.task_id
         LEFT JOIN worker_dispatches w ON w.dispatch_id = f.dispatch_id`

// Why: a released member's host resources are gone, so it leaves the fleet.
const NOT_RELEASED = `COALESCE(w.stage, '') <> 'released'`

const CURRENT_ERA = `(d.status IN ('pending', 'dispatched')
            OR (COALESCE(w.state, '') NOT IN ('stopped', 'abandoned')
              AND d.completed_at >= r.updated_at))`

// Why a cap: each earlier-lead row costs one federationShow per state read.
const EARLIER_LEAD_LIMIT = 20

type SourceRow = Omit<
  RemoteGameMemberSource,
  'finished' | 'startFailed' | 'starting' | 'ticketDone' | 'earlierLead' | 'launch'
> & {
  finished: number
  startFailed: number
  starting: number
  ticketDone: number
  startOptions: string | null
}

const sourceOf = (
  { startOptions, ...row }: SourceRow,
  earlierLead: boolean
): RemoteGameMemberSource => {
  const chosen = startOptions ? chosenLaunchSelectionOf(startOptions) : null
  return {
    ...row,
    finished: row.finished === 1,
    startFailed: row.startFailed === 1,
    starting: row.starting === 1,
    ticketDone: row.ticketDone === 1,
    earlierLead,
    launch: chosen ? gameMemberLaunchOf({ ...chosen, source: 'launch' }) : null,
    repo: repoOf(startOptions)
  }
}

export const sqliteOf = (db: OrchestrationDb): Database.Database =>
  (db as unknown as { db: Database.Database }).db

/**
 * Live remote members of a Run, plus those that finished since the current lead claimed it (the
 * same era cut the inbox uses), so a fresh lead does not inherit yesterday's finished hosts.
 */
export function listRemoteGameMemberSources(
  db: OrchestrationDb,
  runId: string
): RemoteGameMemberSource[] {
  const rows = sqliteOf(db)
    .prepare(
      `SELECT ${SOURCE_COLUMNS}
         ${SOURCE_JOINS}
        WHERE d.run_id = ? AND ${NOT_RELEASED} AND ${CURRENT_ERA}
        ORDER BY d.created_at, d.rowid`
    )
    .all(runId) as SourceRow[]
  return rows.map((row) => sourceOf(row, false))
}

/** The panes that place a Run's lead; `coordinator*` are null once a newer Run took the pane. */
export type EarlierLeadRunPanes = {
  coordinatorHandle: string | null
  coordinatorPaneKey: string | null
  /** The lead pane that created the member's task, which outlives the Run's binding. */
  creatorPaneKey: string | null
  /** The lead's worktree at launch; places the Run once its panes are gone (ORCA-943). */
  leadWorktreeId: string | null
}

/** A Run's lead as this Orca sees it now; `projectKey` is null when no pane places it. */
export type EarlierLeadRunLead = { live: boolean; projectKey: string | null }

/**
 * Unreleased remote members no live lead shows: those of a Run of this lead's project whose lead
 * is gone, and the current Run's from before this lead claimed it. Another live lead's members,
 * and any other project's, stay out.
 */
export function listEarlierLeadRemoteMemberSources(
  db: OrchestrationDb,
  lead: { runId: string; projectKey: string | null },
  leadOf: (run: EarlierLeadRunPanes) => EarlierLeadRunLead
): RemoteGameMemberSource[] {
  const rows = sqliteOf(db)
    .prepare(
      `SELECT ${SOURCE_COLUMNS}, d.run_id AS runId, r.coordinator_handle AS coordinatorHandle,
              r.coordinator_pane_key AS coordinatorPaneKey, t.created_by_pane_key AS creatorPaneKey,
              CASE WHEN json_valid(w.start_options)
                THEN json_extract(w.start_options, '$.leadWorktreeId') END AS leadWorktreeId
         ${SOURCE_JOINS}
        WHERE ${NOT_RELEASED}
          AND COALESCE(w.state, '') NOT IN ('stopped', 'abandoned')
          AND NOT (d.run_id = ? AND ${CURRENT_ERA})
        ORDER BY d.created_at DESC, d.rowid DESC`
    )
    .all(lead.runId) as (SourceRow & EarlierLeadRunPanes & { runId: string })[]
  return rows
    .filter((row) => {
      if (row.runId === lead.runId) {
        return true
      }
      // Why: a lead acts on the members it lists, so another project's must never look like its own (ORCA-848).
      const other = leadOf(row)
      return lead.projectKey !== null && other.projectKey === lead.projectKey && !other.live
    })
    .slice(0, EARLIER_LEAD_LIMIT)
    .toReversed()
    .map(
      ({
        runId: _runId,
        coordinatorHandle: _handle,
        coordinatorPaneKey: _pane,
        creatorPaneKey: _creator,
        leadWorktreeId: _leadWorktree,
        ...row
      }) => sourceOf(row, true)
    )
}

/**
 * Task titles of every Run's remote members still holding their host's resources, failed ones aside,
 * for the name pool. Not scoped to a project (the home Run DB does not record one), so these give way
 * before a launch takes a numbered name.
 */
export function liveRemoteMemberTitlesOf(db: OrchestrationDb): string[] {
  const rows = sqliteOf(db)
    .prepare(
      `SELECT t.task_title AS taskTitle
         ${SOURCE_JOINS}
        WHERE ${NOT_RELEASED}
          AND COALESCE(w.state, '') NOT IN ('stopped', 'abandoned', 'failed')
          AND t.task_title IS NOT NULL
        ORDER BY d.created_at, d.rowid`
    )
    .all() as { taskTitle: string }[]
  return rows.map((row) => row.taskTitle)
}

/**
 * One source per host worktree: a later `worker-start --on --worktree` there is the same member, so
 * its newest dispatch speaks for it under the first one's title (ORCA-854).
 */
function oneSourcePerWorktree(
  sources: readonly RemoteGameMemberSource[]
): RemoteGameMemberSource[] {
  const groups = Map.groupBy(sources, (source) =>
    source.remoteWorktreeId
      ? `${source.environmentId}\0${source.remoteWorktreeId}`
      : `dispatch\0${source.dispatchId}`
  )
  return [...groups.values()].map((group) => {
    const [oldest, ...later] = group.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
    const newest = later.at(-1) ?? oldest!
    return { ...newest, taskTitle: oldest!.taskTitle ?? newest.taskTitle }
  })
}

/** Fleet rows for remote members; a host that does not answer still lists its member, state unknown. */
export async function remoteGameMembersOf(
  sources: readonly RemoteGameMemberSource[],
  reads: RemoteMemberReads
): Promise<GameAgent[]> {
  const answering = reads.answeringHosts?.().catch(() => new Set<string>())
  const heard = new Set<string>()
  const members = await Promise.all(
    oneSourcePerWorktree(sources).map(async (source): Promise<GameAgent | null> => {
      const answer = await reads.showOf(source).then(
        (show) => ({ answered: true, show, readError: null }),
        (error: unknown) => ({ answered: false, show: null, readError: gameHostReadErrorOf(error) })
      )
      const { show } = answer
      if (answer.answered) {
        heard.add(source.environmentId)
      }
      const { starting, gone, agent, state } = remoteMemberReadingOf(source, answer)
      // Why: an earlier lead's member is only worth listing while its terminal still runs.
      if (source.earlierLead && (show === null || gone)) {
        return null
      }
      const hosted = show?.branch
        ? await reads.reviewOf(show.branch, source.repo).catch(() => null)
        : null
      const review = hosted ? gameReviewOf(hosted) : null
      const lastActivityAt = latestActivityOf(source.lastActivityAt, agent?.updatedAt)
      // Why the home's launch last: the host's hooks may have seen the member move off it.
      const launch = agent?.launch ?? source.launch
      const reportClaims = workerReportClaimsOf(source.taskResult ?? null)
      return {
        paneKey: `remote:${source.dispatchId}`,
        displayName: source.taskTitle ?? source.dispatchId,
        agentType: agent?.agentType ?? null,
        state,
        toolName: agent?.toolName ?? null,
        ...(agent?.toolInput ? { toolInput: agent.toolInput } : {}),
        isLeader: false,
        isMember: true,
        ...(agent ? { hookAt: agent.updatedAt } : {}),
        ...(agent?.backgroundOnly && state === 'working' ? { backgroundWait: true as const } : {}),
        remote: {
          host: source.hostName,
          environmentId: source.environmentId,
          stateKnown: answer.answered,
          repo: source.repo ?? null,
          ...(answer.readError ? { readError: answer.readError } : {}),
          ...(source.earlierLead ? { earlierLead: true as const } : {}),
          ...(source.ticketDone ? { ticketDone: true as const } : {}),
          ...(gone ? { gone: true as const } : {}),
          ...(starting ? { starting: true as const } : {}),
          ...(source.undeliveredSince ? { undeliveredSince: source.undeliveredSince } : {}),
          ...(source.undeliveredSince && source.undeliveredReason
            ? { undeliveredReason: source.undeliveredReason }
            : {}),
          ...(show?.asleep ? { asleep: true as const } : {}),
          ...(source.startFailed && !agent
            ? {
                startFailed: true as const,
                ...(source.startError ? { startError: source.startError } : {})
              }
            : {})
        },
        ...(source.remoteTerminalHandle ? { terminalHandle: source.remoteTerminalHandle } : {}),
        ...(source.remoteWorktreeId && show?.branch
          ? {
              worktree: {
                id: source.remoteWorktreeId,
                branch: show.branch,
                displayName: source.taskTitle ?? show.branch
              }
            }
          : {}),
        ...(review ? { review } : {}),
        ...(agent?.limit ? { limit: agent.limit } : {}),
        // Why a home-side id: the host keeps its account ids; this one only keys the tag and counts.
        ...(agent?.account
          ? {
              account: {
                ...agent.account,
                id: remoteGameAccountIdOf(source.environmentId, agent.account.email)
              }
            }
          : agent?.globalLogin
            ? { globalLogin: true as const }
            : {}),
        ...(agent?.advisor ? { advisor: agent.advisor } : {}),
        ...(agent?.steward ? { steward: agent.steward } : {}),
        ...(agent?.subagents ? { subagents: agent.subagents } : {}),
        ...(launch ? { launch } : {}),
        ...(reportClaims ? { reportClaims } : {}),
        ...(lastActivityAt ? { lastActivityAt } : {}),
        ...(agent?.stateStartedAt ? { stateSince: agent.stateStartedAt } : {})
      }
    })
  )
  return withHostAnswered(members, new Set([...heard, ...((await answering) ?? [])]))
}

function latestActivityOf(dispatchAt: string | null, hookAt: number | undefined): string | null {
  const hook = hookAt ? new Date(hookAt).toISOString() : null
  if (!dispatchAt || !hook) {
    return dispatchAt ?? hook
  }
  return Date.parse(hook) > Date.parse(dispatchAt) ? hook : dispatchAt
}
