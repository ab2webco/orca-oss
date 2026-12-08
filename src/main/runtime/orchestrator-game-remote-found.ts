import { gameAgentOf, type GameAgent } from '../../shared/orchestrator-game-state'
import type { RuntimeWorktreePsSummary } from '../../shared/runtime-types'
import { STOPPED_MEMBER_RELEASE_GRACE_MS } from '../../shared/orchestrator-game-stopped-members'
import {
  releaseCutoffSecondOf,
  type RemoteMemberWorktree
} from './orchestrator-game-remote-member-worktrees'

/** One paired host's `worktree.ps` worktrees, as read at `readAt` (ms); `answering` is its last reread's outcome. */
export type RemoteHostSessions = {
  environmentId: string
  host: string
  worktrees: readonly RuntimeWorktreePsSummary[]
  readAt: number
  answering: boolean
}

/** Key of a host worktree a lead already lists, as `remoteFoundSessionsOf` matches it. */
export const remoteWorktreeKeyOf = (environmentId: string, worktreeId: string): string =>
  `${environmentId}\0${worktreeId}`

/**
 * Host worktrees no found row may claim (ORCA-1377): those the lead lists, its live remote members'
 * even with no branch (a detached HEAD), those released since the host read that still shows them,
 * and those of a member that left the fleet at its stop while its release is still due (ORCA-1623).
 */
export function listedRemoteWorktreesOf(
  agents: readonly GameAgent[],
  placed: readonly RemoteMemberWorktree[],
  hosts: readonly RemoteHostSessions[],
  now: number = Date.now()
): Set<string> {
  const live = remoteMemberDispatchIdsOf(
    agents.filter((agent) => agent.remote && !agent.remote.gone)
  )
  const readAt = new Map(hosts.map((one) => [one.environmentId, one.readAt]))
  const releasedSinceRead = (one: RemoteMemberWorktree): boolean => {
    const read = readAt.get(one.environmentId)
    return (
      one.releasedAt !== null &&
      read !== undefined &&
      one.releasedAt / 1000 >= releaseCutoffSecondOf(read)
    )
  }
  const releaseDue = (one: RemoteMemberWorktree): boolean =>
    one.settledAt !== null &&
    one.settledAt / 1000 >= releaseCutoffSecondOf(now - STOPPED_MEMBER_RELEASE_GRACE_MS)
  return new Set([
    ...agents.flatMap((agent) =>
      agent.remote?.environmentId && agent.worktree
        ? [remoteWorktreeKeyOf(agent.remote.environmentId, agent.worktree.id)]
        : []
    ),
    ...placed
      .filter(
        (one) =>
          (one.releasedAt === null && live.has(one.dispatchId)) ||
          releasedSinceRead(one) ||
          releaseDue(one)
      )
      .map((one) => remoteWorktreeKeyOf(one.environmentId, one.worktreeId))
  ])
}

/** Dispatch ids of the lead's members on paired hosts, in any stage, as their fleet rows hold them. */
export const remoteMemberDispatchIdsOf = (agents: readonly GameAgent[]): Set<string> =>
  new Set(
    agents.flatMap((agent) =>
      agent.paneKey.startsWith('remote:') ? [agent.paneKey.slice('remote:'.length)] : []
    )
  )

/**
 * Agents of this project on paired hosts that no lead lists: not a host's own lead or its members,
 * not in a worktree a lead already shows, not a pane a lead's own Dispatch placed (`dispatches`),
 * and not a hydrated row (ORCA-943). Found rows hold no slot.
 */
export function remoteFoundSessionsOf(
  hosts: readonly RemoteHostSessions[],
  project: { repoName: string; listed: ReadonlySet<string>; dispatches?: ReadonlySet<string> }
): GameAgent[] {
  return hosts.flatMap(({ environmentId, host, worktrees, answering }) => {
    const rows = worktrees.flatMap((one) => one.agents)
    const present = new Set(rows.map((row) => row.paneKey))
    const parents = new Set(rows.flatMap((row) => (row.parentPaneKey ? [row.parentPaneKey] : [])))
    return worktrees
      .filter(
        (one) =>
          one.repo === project.repoName &&
          // Why: a host's main checkout is where its own lead runs, never a ticket worktree.
          !one.isMainWorktree &&
          !one.isArchived &&
          !project.listed.has(remoteWorktreeKeyOf(environmentId, one.worktreeId))
      )
      .flatMap((one) =>
        one.agents
          .filter(
            (row) =>
              !row.restoredUnconfirmed &&
              // Why (ORCA-1513): a member still starting or shown gone has no worktree on its row yet.
              !(row.homeDispatchId && project.dispatches?.has(row.homeDispatchId)) &&
              !parents.has(row.paneKey) &&
              (!row.parentPaneKey || !present.has(row.parentPaneKey))
          )
          .map(
            (row): GameAgent => ({
              ...gameAgentOf(row, null),
              paneKey: `remote-found:${environmentId}:${row.paneKey}`,
              displayName: row.displayName ?? row.taskTitle ?? one.displayName,
              isMember: true,
              found: true,
              remote: { host, environmentId, stateKnown: answering },
              worktree: {
                id: one.worktreeId,
                branch: one.branch.replace(/^refs\/heads\//, ''),
                displayName: one.displayName
              },
              ...(row.lastActivityAt ? { lastActivityAt: row.lastActivityAt } : {}),
              stateSince: row.stateStartedAt,
              hookAt: row.updatedAt
            })
          )
      )
  })
}

// Why 30 s: each read is a `worktree.ps` sweep on the host, and the band polls every 30 s.
const FRESH_MS = 30_000

type CachedSessions = {
  /** When the last reread started, answered or not. */
  at: number
  /** When the read `worktrees` came from started. */
  readAt: number
  worktrees: RuntimeWorktreePsSummary[]
  answered: boolean
  /** When the reread in flight started. */
  refreshSince?: number
}

/**
 * Each paired host's worktrees; a stale read serves while it rereads. Why (ORCA-1395): a host whose
 * reread failed, or hangs past a poll, keeps its last worktrees as not answering instead of none.
 */
export class RemoteHostSessionsReader {
  private readonly cache = new Map<string, CachedSessions>()

  constructor(
    private readonly deps: {
      list: () => readonly { id: string; name: string }[]
      readPs: (environmentId: string) => Promise<{ worktrees?: RuntimeWorktreePsSummary[] }>
      now?: () => number
    }
  ) {}

  async read(): Promise<RemoteHostSessions[]> {
    const environments = this.deps.list()
    const ids = new Set(environments.map((one) => one.id))
    for (const key of this.cache.keys()) {
      if (!ids.has(key)) {
        this.cache.delete(key)
      }
    }
    return await Promise.all(
      environments.map(async ({ id, name }) => ({
        environmentId: id,
        host: name,
        ...(await this.worktreesOf(id))
      }))
    )
  }

  private async worktreesOf(
    environmentId: string
  ): Promise<{ worktrees: RuntimeWorktreePsSummary[]; readAt: number; answering: boolean }> {
    const cached = this.cache.get(environmentId) ?? (await this.reread(environmentId))
    if (this.now() - cached.at >= FRESH_MS && cached.refreshSince === undefined) {
      cached.refreshSince = this.now()
      void this.reread(environmentId)
    }
    const hung = cached.refreshSince !== undefined && this.now() - cached.refreshSince >= FRESH_MS
    return {
      worktrees: cached.worktrees,
      readAt: cached.readAt,
      answering: cached.answered && !hung
    }
  }

  private async reread(environmentId: string): Promise<CachedSessions> {
    // Why the start: a worktree released while the host answers may still be in what it lists.
    const at = this.now()
    const read = await this.deps.readPs(environmentId).then(
      (ps) => ps.worktrees ?? [],
      () => null
    )
    const last = this.cache.get(environmentId)
    const entry: CachedSessions = read
      ? { at, readAt: at, worktrees: read, answered: true }
      : { at, readAt: last?.readAt ?? at, worktrees: last?.worktrees ?? [], answered: false }
    this.cache.set(environmentId, entry)
    return entry
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }
}
