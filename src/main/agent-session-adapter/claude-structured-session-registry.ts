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
    return { session, created: true }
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
    await session.close()
    return true
  }
}

export const claudeStructuredSessions = new ClaudeStructuredSessionRegistry()
