import { openClaudeSdkConnection } from '../claude/claude-sdk-connection'
import {
  resolveClaudeStructuredLaunch,
  type ClaudeStructuredWorktree
} from './claude-structured-launch'
import {
  ClaudeStructuredSession,
  type ClaudeStructuredSessionDeps
} from './claude-structured-session'
import type { StructuredChatSession } from './structured-chat-session'

/** What a chat carries beyond its worktree: the conversation it resumes, its saved picks, and who
 *  hears its id and picks. */
export type ClaudeStructuredSessionContinuity = Pick<
  ClaudeStructuredSessionDeps,
  'resumeFrom' | 'onClaudeSession' | 'picks' | 'onPicks' | 'accountModels'
>

export type MakeClaudeStructuredSession = (
  sessionId: string,
  worktree: ClaudeStructuredWorktree,
  continuity?: ClaudeStructuredSessionContinuity
) => ClaudeStructuredSession

const makeSession: MakeClaudeStructuredSession = (sessionId, worktree, continuity) =>
  new ClaudeStructuredSession(sessionId, {
    open: (launch, handlers) => openClaudeSdkConnection(launch, handlers),
    launch: () => resolveClaudeStructuredLaunch(worktree),
    ...continuity
  })

/** The live structured chats in this process (Claude's and Codex's), by Orca session id. */
export class ClaudeStructuredSessionRegistry {
  private readonly sessions = new Map<string, StructuredChatSession>()
  private readonly worktrees = new Map<string, ClaudeStructuredWorktree>()
  private readonly heldListeners = new Set<(held: boolean) => void>()

  constructor(private readonly make: MakeClaudeStructuredSession = makeSession) {}

  /** Returns the session for the id, creating it on first sight; `created` says which. */
  create(
    sessionId: string,
    worktree: ClaudeStructuredWorktree,
    continuity?: ClaudeStructuredSessionContinuity
  ): { session: ClaudeStructuredSession; created: boolean } {
    return this.createWith(sessionId, worktree, () => this.make(sessionId, worktree, continuity))
  }

  /** As create, with the agent's own session; an id already held keeps its session. */
  createWith<T extends StructuredChatSession>(
    sessionId: string,
    worktree: ClaudeStructuredWorktree,
    make: () => T
  ): { session: T; created: boolean } {
    const existing = this.sessions.get(sessionId)
    if (existing) {
      return { session: existing as T, created: false }
    }
    const session = make()
    this.sessions.set(sessionId, session)
    this.worktrees.set(sessionId, worktree)
    if (this.sessions.size === 1) {
      this.notifyHeld()
    }
    return { session, created: true }
  }

  /** Whether this process holds a structured chat, live or saved by an earlier run. */
  holdsSessions(): boolean {
    return this.sessions.size > 0
  }

  onHeldChanged(listener: (held: boolean) => void): () => void {
    this.heldListeners.add(listener)
    return () => this.heldListeners.delete(listener)
  }

  private notifyHeld(): void {
    const held = this.holdsSessions()
    for (const listener of this.heldListeners) {
      listener(held)
    }
  }

  /** The worktree the chat runs in: its folder and the account its pane is pinned to. */
  worktreeOf(sessionId: string): ClaudeStructuredWorktree | undefined {
    return this.worktrees.get(sessionId)
  }

  list(): StructuredChatSession[] {
    return [...this.sessions.values()]
  }

  get(sessionId: string): StructuredChatSession | undefined {
    return this.sessions.get(sessionId)
  }

  async close(sessionId: string): Promise<boolean> {
    const session = this.sessions.get(sessionId)
    if (!session) {
      return false
    }
    this.sessions.delete(sessionId)
    this.worktrees.delete(sessionId)
    if (this.sessions.size === 0) {
      this.notifyHeld()
    }
    await session.close()
    return true
  }
}

export const claudeStructuredSessions = new ClaudeStructuredSessionRegistry()
