import type {
  GameEvent,
  GameEventKind,
  GameEventMerge
} from '../../shared/orchestrator-game-events'
import type { GameBoardCaller, GameBoardProject } from './orchestrator-game-board'

export type GameEventPost = GameBoardCaller &
  Pick<GameEvent, 'host'> & {
    kind: GameEventKind
    ticket?: string
    text?: string
    /** Kept once per project: what sweep and fleet observe on every run. */
    key?: string
    merge?: GameEventMerge
  }

/** The event a post records on the project's board, stamped `at`. */
export function gameBoardEventOf(
  args: GameEventPost,
  project: GameBoardProject,
  at: string
): GameEvent {
  // Why: a member always posts under its own ticket, so one cannot write another's line.
  const ticket = project.isMember
    ? project.memberTicket
    : (args.ticket?.trim().toUpperCase() ?? null)
  return {
    at,
    kind: args.kind,
    ticket: ticket || null,
    text: args.text?.trim() || null,
    by: project.isMember ? (project.memberTicket ?? 'member') : 'lead',
    ...(args.key ? { key: args.key } : {}),
    // Why not over RPC: only the host's own read of the review may call a merge perfect.
    ...(args.merge && args.kind === 'merged' ? { merge: args.merge } : {}),
    ...(args.host?.trim() ? { host: args.host.trim() } : {})
  }
}
