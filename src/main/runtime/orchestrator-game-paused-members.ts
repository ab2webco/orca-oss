import type { AgentStatusOrchestrationContext } from '../../shared/agent-status-types'
import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { finishedSignalOf } from '../../shared/orchestrator-game-member-finished'
import { pausedAndUnlistedMembersOf } from '../../shared/orchestrator-game-adopted-members'
import type {
  GameMemberSession,
  GameMemberSessionPatch,
  GamePausedCauseOf,
  GamePausedMember,
  GameUnlistedMember
} from '../../shared/orchestrator-game-member-sessions'
import {
  queuedMembersOf,
  type GameQueuedMember,
  type GameSetupQueueEntry
} from '../../shared/orchestrator-game-queued-members'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import type { GameMemberSessionStore } from './orchestrator-game-member-session-store'

export type GamePausedMembersView = {
  paused: GamePausedMember[]
  queued: GameQueuedMember[]
  unlisted: GameUnlistedMember[]
  /** Every ticket saved now, finished ones too: what `resume-members --discard` can free; absent when unread. */
  saved?: string[]
  error: string | null
}

type Deps = {
  store: GameMemberSessionStore
  contextOf: (terminalHandle: string) => AgentStatusOrchestrationContext | undefined
  /** The live agent's own conversation id, null until its hooks report one. */
  sessionIdOf: (terminalHandle: string) => string | null
  /** Why a saved member is not live while its terminal is open; null when the terminal is gone. */
  causeOf?: GamePausedCauseOf
  /** Whether the lead released a dispatch's worker; a released adopted member is gone (ORCA-1141). */
  releasedDispatch?: (dispatchId: string) => boolean
  /** True only when its repo answered without it; an unreachable host is not gone. */
  worktreeGone?: (worktreeId: string) => Promise<boolean>
  /** Whether nothing will run the task again by itself: gone, completed, or its newest dispatch ended. */
  taskEnded?: (taskId: string) => boolean
  /** Whether a dispatch's worker still runs on a paired host, as this home records it (ORCA-1759). */
  livePairedHostDispatch?: (dispatchId: string) => boolean
}

const REMOTE_PANE = 'remote:'

/**
 * The saved member this agent's own launch made: its task here, its dispatch on a paired host.
 * Why before the name: a queued launch saved no worktree, and a ticket like CHECK-MAIN has no number to read back (ORCA-1172).
 */
function launchedTicketOf(
  agent: GameAgent,
  members: readonly GameMemberSession[],
  taskIdOf: (terminalHandle: string) => string | undefined
): string | null {
  if (agent.remote) {
    const dispatchId = agent.paneKey.startsWith(REMOTE_PANE)
      ? agent.paneKey.slice(REMOTE_PANE.length)
      : null
    return dispatchId
      ? (members.find((one) => one.dispatchId === dispatchId)?.ticket ?? null)
      : null
  }
  const taskId = agent.terminalHandle ? taskIdOf(agent.terminalHandle) : undefined
  return taskId ? (members.find((one) => one.taskId === taskId)?.ticket ?? null) : null
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message.replace(/^Members not saved: /, '') : String(error)

/** Keeps each project's members on disk while they run, so the lead finds them after a restart. */
export class GamePausedMembers {
  constructor(private readonly deps: Deps) {}

  /**
   * Saves what each live member needs to resume and returns the saved ones not live now. Never
   * throws: the game state it rides on must not fail on this.
   */
  async note(
    projectKey: string,
    agents: readonly GameAgent[],
    liveWorktreeIds: ReadonlySet<string> = new Set(),
    setup: { queued: readonly GameSetupQueueEntry[]; starting: readonly string[] } = {
      queued: [],
      starting: []
    }
  ): Promise<GamePausedMembersView> {
    const saved = await this.deps.store.read(projectKey)
    const taskIdOf = (handle: string): string | undefined => this.deps.contextOf(handle)?.taskId
    // Why not found ones: no launch of this lead started them, so there is nothing of its own to resume (ORCA-914).
    const live = agents.flatMap((agent) => {
      const ticket =
        agent.isMember && !agent.found
          ? (launchedTicketOf(agent, saved.ok ? saved.members : [], taskIdOf) ??
            ticketOfMember(agent))
          : null
      return ticket ? [{ agent, ticket }] : []
    })
    let error: string | null = null
    try {
      // Why: a remote member has no local session to save or resume, but its launch record must not read as paused (ORCA-824, ORCA-864).
      await this.deps.store.upsert(
        projectKey,
        live
          .filter(({ agent }) => !agent.remote)
          .map(({ agent, ticket }) => this.patchOf(agent, ticket))
      )
    } catch (failure) {
      error = errorText(failure)
    }
    const read = await this.deps.store.read(projectKey)
    if (!read.ok) {
      return { paused: [], queued: [], unlisted: [], error: read.reason }
    }
    const tickets = new Set(live.map((one) => one.ticket))
    const starting = new Set([...setup.starting, ...setup.queued.map((entry) => entry.taskId)])
    const liveNow = { tickets, worktreeIds: liveWorktreeIds }
    // Why: its worktree lives on its own host, which this host's scan reads as gone, and a read
    // that began before its launch does not list it yet, so only its home dispatch judges it (ORCA-1759).
    const elsewhere = new Set(
      read.members
        .filter(
          (one) =>
            !tickets.has(one.ticket) &&
            one.dispatchId !== null &&
            this.deps.livePairedHostDispatch?.(one.dispatchId) === true
        )
        .map((one) => one.ticket)
    )
    const missed = read.members.filter(
      (one) => !tickets.has(one.ticket) && !elsewhere.has(one.ticket)
    )
    const gone = await this.goneWorktreesOf(missed)
    // Why drop and not only mark: nothing is left to resume, and a lead's cleanup never runs discard.
    const dropped = missed.filter(
      (one) =>
        (one.worktreeId !== null && gone.has(one.worktreeId)) ||
        (one.dispatchId !== null && this.deps.releasedDispatch?.(one.dispatchId) === true) ||
        this.endedWithoutWorktree(one, starting)
    )
    let members = read.members
    if (dropped.length > 0) {
      try {
        await this.deps.store.remove(
          projectKey,
          dropped.map((one) => one.ticket)
        )
        members = members.filter((one) => !dropped.includes(one))
      } catch (failure) {
        error = errorText(failure)
      }
    }
    const livePaneKeys = new Set(
      agents.flatMap((agent) =>
        agent.isMember && !agent.found && !agent.remote ? [agent.paneKey] : []
      )
    )
    // Why again: a release must hide the member even when dropping it from the store failed.
    const kept = members.filter(
      (one) => !(one.dispatchId && this.deps.releasedDispatch?.(one.dispatchId))
    )
    return {
      ...pausedAndUnlistedMembersOf({
        members: kept.filter((one) => !elsewhere.has(one.ticket)),
        live: liveNow,
        livePaneKeys,
        starting,
        causeOf: this.deps.causeOf ?? (() => null),
        gone
      }),
      queued: queuedMembersOf(members, setup.queued),
      saved: kept.map((one) => one.ticket),
      error
    }
  }

  /** A launch, recorded before its agent runs so a launch cut short is still found. */
  async record(projectKey: string, patch: GameMemberSessionPatch): Promise<void> {
    await this.deps.store.upsert(projectKey, patch)
  }

  async forget(projectKey: string, tickets: readonly string[]): Promise<void> {
    await this.deps.store.remove(projectKey, tickets)
  }

  /** Frees the members saved for a worktree Orca just removed; returns their tickets. */
  async forgetWorktree(projectKey: string, worktreeId: string): Promise<string[]> {
    return this.deps.store.removeWhere(projectKey, (one) => one.worktreeId === worktreeId)
  }

  // Why: with no worktree and no dispatch left to run it, no other check ever frees it (ORCA-1483).
  private endedWithoutWorktree(member: GameMemberSession, starting: ReadonlySet<string>): boolean {
    return (
      member.worktreeId === null &&
      !member.adoptedPaneKey &&
      !starting.has(member.taskId) &&
      this.deps.taskEnded?.(member.taskId) === true
    )
  }

  private async goneWorktreesOf(members: readonly GameMemberSession[]): Promise<Set<string>> {
    const worktreeGone = this.deps.worktreeGone
    if (!worktreeGone) {
      return new Set()
    }
    const ids = new Set(
      members.flatMap((one) =>
        one.worktreeId !== null && one.lastState !== 'finished' ? [one.worktreeId] : []
      )
    )
    const gone = await Promise.all(
      [...ids].map(async (id) => ((await worktreeGone(id).catch(() => false)) ? [id] : []))
    )
    return new Set(gone.flat())
  }

  private patchOf(agent: GameAgent, ticket: string): GameMemberSessionPatch {
    const handle = agent.terminalHandle
    const context = handle ? this.deps.contextOf(handle) : undefined
    const sessionId = handle ? this.deps.sessionIdOf(handle) : null
    // Why: done work is never resumed, busy or not; a completed dispatch's worker_done succeeded.
    const finished = finishedSignalOf(agent) !== null || context?.dispatchStatus === 'completed'
    return {
      ticket,
      name: agent.displayName,
      ...(context?.orchestrationRunId
        ? {
            runId: context.orchestrationRunId,
            taskId: context.taskId,
            dispatchId: context.dispatchId
          }
        : {}),
      ...(agent.worktree ? { worktreeId: agent.worktree.id, branch: agent.worktree.branch } : {}),
      agent: agent.agentType,
      ...(agent.account ? { accountId: agent.account.id, account: agent.account.email } : {}),
      ...(sessionId ? { sessionId } : {}),
      lastState: finished ? 'finished' : agent.state
    }
  }
}
