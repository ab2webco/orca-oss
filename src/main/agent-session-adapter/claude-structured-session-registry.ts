import { openClaudeSdkConnection } from '../claude/claude-sdk-connection'
import {
  resolveClaudeStructuredLaunch,
  type ClaudeStructuredWorktree
} from './claude-structured-launch'
import { ClaudeStructuredSession } from './claude-structured-session'

export type MakeClaudeStructuredSession = (
  sessionId: string,
  worktree: ClaudeStructuredWorktree
) => ClaudeStructuredSession

const makeSession: MakeClaudeStructuredSession = (sessionId, worktree) =>
  new ClaudeStructuredSession(sessionId, {
    open: (launch, handlers) => openClaudeSdkConnection(launch, handlers),
    launch: () => resolveClaudeStructuredLaunch(worktree)
  })

/** The live structured Claude chats in this process, by Orca session id. */
export class ClaudeStructuredSessionRegistry {
  private readonly sessions = new Map<string, ClaudeStructuredSession>()
  private readonly worktrees = new Map<string, ClaudeStructuredWorktree>()
  private readonly heldListeners = new Set<(held: boolean) => void>()

  constructor(private readonly make: MakeClaudeStructuredSession = makeSession) {}

  /** Returns the session for the id, creating it on first sight; `created` says which. */
  create(
    sessionId: string,
    worktree: ClaudeStructuredWorktree
  ): { session: ClaudeStructuredSession; created: boolean } {
    const existing = this.sessions.get(sessionId)
    if (existing) {
      return { session: existing, created: false }
    }
    const session = this.make(sessionId, worktree)
    this.sessions.set(sessionId, session)
    this.worktrees.set(sessionId, worktree)
    if (this.sessions.size === 1) {
      this.notifyHeld()
    }
    return { session, created: true }
  }

  /** Whether this process holds a structured chat; only live ones until chats are saved. */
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

  get(sessionId: string): ClaudeStructuredSession | undefined {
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
