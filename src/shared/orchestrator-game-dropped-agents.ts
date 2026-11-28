import { z } from 'zod'
import type { GameAgent } from './orchestrator-game-state'
import type { GameForgottenAgent } from './orchestrator-game-forgotten-agents'

/** An agent the lead dropped from its fleet: hidden, never killed, until `orca game adopt` (ORCA-943). */
export type GameDroppedAgent = {
  /** The worktree or folder it runs in, kept so removing that workspace forgets the drop (ORCA-1478). */
  worktreeId: string
  /** The paired host it runs on; null on this machine. */
  environmentId: string | null
  /**
   * The row keys of the dropped session (ORCA-1485): its pane key, and on a paired host also the
   * found row it becomes once detached. Absent from an older Orca's entry, which hides by worktree.
   */
  sessions?: string[]
  name: string
  droppedAt: string
}

const VERSION = 1
// Why a cap: a lead that drops and never adopts must not grow the file without end.
const MAX = 100
const TEXT_MAX = 400

export type GameDropTarget = Pick<GameDroppedAgent, 'worktreeId' | 'environmentId' | 'sessions'>

/**
 * The drop target of one session, by its pane key, which a restart keeps (the workspace session
 * stores it). A member in the lead's own worktree or folder runs in `leadWorktreeId`; a paired
 * host's row with no worktree is never dropped, since its host no longer knows it.
 */
export function gameDropTargetOf(
  agent: Pick<GameAgent, 'paneKey' | 'worktree' | 'remote'>,
  leadWorktreeId: string | null = null
): GameDropTarget | null {
  const worktreeId = agent.worktree?.id ?? (agent.remote ? null : leadWorktreeId)
  return worktreeId
    ? {
        worktreeId,
        environmentId: agent.remote?.environmentId ?? null,
        sessions: [agent.paneKey]
      }
    : null
}

const UUID_TAIL = /:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Why the leaf: a paired host's pane keeps its leaf uuid while its tab key form differs between readers.
const sameSession = (a: string, b: string): boolean =>
  a === b || (UUID_TAIL.test(a) && a.slice(a.lastIndexOf(':')) === b.slice(b.lastIndexOf(':')))

/** One entry and one target name the same drop: by session when both carry one, else by worktree. */
const sameDrop = (a: GameDropTarget, b: GameDropTarget): boolean =>
  a.environmentId === b.environmentId &&
  (a.sessions && b.sessions
    ? a.sessions.some((one) => b.sessions!.some((other) => sameSession(one, other)))
    : a.worktreeId === b.worktreeId)

const Text = z.string().min(1).max(TEXT_MAX)
const Entry = z.object({
  worktreeId: Text,
  environmentId: Text.nullable(),
  sessions: z.array(Text).min(1).max(4).optional(),
  name: Text,
  droppedAt: Text
})

/** An unreadable file or entry drops nothing: the worst it does is show the agents again. */
export function parseGameDroppedAgents(text: string): GameDroppedAgent[] {
  try {
    const file = JSON.parse(text) as { dropped?: unknown }
    const raw = Array.isArray(file.dropped) ? file.dropped : []
    return raw.flatMap((one) => Entry.safeParse(one).data ?? []).slice(-MAX)
  } catch {
    return []
  }
}

export const serializeGameDroppedAgents = (
  dropped: readonly GameDroppedAgent[],
  forgotten: readonly GameForgottenAgent[] = []
): string =>
  `${JSON.stringify({ version: VERSION, dropped, ...(forgotten.length > 0 ? { forgotten } : {}) }, null, 2)}\n`

export function withDroppedGameAgent(
  dropped: readonly GameDroppedAgent[],
  drop: GameDropTarget & { name: string; at: string }
): GameDroppedAgent[] {
  const { worktreeId, environmentId, sessions, name, at } = drop
  return [
    ...withoutDroppedGameAgent(dropped, drop),
    { worktreeId, environmentId, ...(sessions ? { sessions } : {}), name, droppedAt: at }
  ].slice(-MAX)
}

export const withoutDroppedGameAgent = (
  dropped: readonly GameDroppedAgent[],
  target: GameDropTarget
): GameDroppedAgent[] => dropped.filter((one) => !sameDrop(one, target))

/** The lead's fleet without the agents it dropped, and those dropped agents, which adopt can bring back. */
export function splitDroppedGameAgents(
  agents: readonly GameAgent[],
  dropped: readonly GameDroppedAgent[]
): { agents: GameAgent[]; dropped: GameAgent[] } {
  // Why '' for no worktree: an older entry, kept by worktree only, never hides such a row.
  const isDropped = (agent: GameAgent): boolean =>
    !agent.isLeader &&
    dropped.some((one) =>
      sameDrop(one, {
        worktreeId: agent.worktree?.id ?? '',
        environmentId: agent.remote?.environmentId ?? null,
        sessions: [agent.paneKey]
      })
    )
  return {
    agents: agents.filter((agent) => !isDropped(agent)),
    dropped: agents.filter(isDropped)
  }
}
