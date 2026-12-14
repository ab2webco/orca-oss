import type { AgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { codexStructuredPermissionPolicy } from '../../shared/agent-launch/permissions/codex-permission-policy'
import type {
  CodexAppServerLaunch,
  openCodexAppServerConnection
} from '../codex/app-server/codex-app-server-connection'
import type {
  CodexAppServerConnection,
  CodexAppServerServerRequest
} from '../codex/app-server/codex-app-server-connection-types'
import {
  readCodexThreadId,
  readCodexTurnId
} from '../codex/app-server/codex-structured-thread-facts'

export type OpenCodexConnection = typeof openCodexAppServerConnection

/** What a thread open reports: the thread and the settings it runs with. */
export type CodexOpenedThread = {
  threadId: string
  model: unknown
  effort: unknown
}

export type CodexThreadEvents = {
  onNotification: (method: string, params: unknown) => void
  onServerRequest: (request: CodexAppServerServerRequest) => void
  onUnhandledFrame: (kind: string, payload: unknown) => void
  /** The app-server ended; `expected` when this side closed it. */
  onEnded: (error: Error, expected: boolean) => void
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

/**
 * One `codex app-server` run for a chat: spawned on the chat's account home, with its thread
 * started or resumed under the chat's permission mode, as upstream's session start opens it.
 */
export class CodexThreadConnection {
  /** Turns Codex reported started and not yet completed, oldest first. */
  readonly activeTurnIds: string[] = []
  private readonly turnEndWaits = new Map<() => void, string>()

  private constructor(
    readonly connection: CodexAppServerConnection,
    readonly threadId: string
  ) {}

  static async open(input: {
    open: OpenCodexConnection
    launch: CodexAppServerLaunch
    resumeThreadId: string | null
    permissionMode: AgentChatPermissionMode
    model?: string
    events: CodexThreadEvents
  }): Promise<{ thread: CodexThreadConnection; opened: CodexOpenedThread }> {
    let thread: CodexThreadConnection | null = null
    const connection = await input.open(input.launch, {
      onNotification: (method, params) => {
        thread?.observe(method, params)
        input.events.onNotification(method, params)
      },
      onServerRequest: input.events.onServerRequest,
      onUnhandledFrame: input.events.onUnhandledFrame,
      onExit: (error, exit) => {
        thread?.releaseTurnEndWaits()
        input.events.onEnded(error, exit?.expected === true)
      }
    })
    try {
      const settings = {
        cwd: input.launch.cwd,
        ...codexStructuredPermissionPolicy(input.permissionMode)
      }
      const reply = record(
        input.resumeThreadId
          ? await connection.request('thread/resume', {
              threadId: input.resumeThreadId,
              ...settings,
              excludeTurns: true
            })
          : await connection.request('thread/start', {
              ...settings,
              threadSource: 'user',
              ...(input.model ? { model: input.model } : {})
            })
      )
      const threadId = readCodexThreadId(reply) ?? input.resumeThreadId
      if (!threadId) {
        throw new Error('Codex opened a thread without naming it.')
      }
      thread = new CodexThreadConnection(connection, threadId)
      return {
        thread,
        opened: { threadId, model: reply?.model, effort: reply?.reasoningEffort }
      }
    } catch (error) {
      await connection.close()
      throw error
    }
  }

  get runningTurnId(): string | null {
    return this.activeTurnIds.at(-1) ?? null
  }

  private observe(method: string, params: unknown): void {
    if (readCodexThreadId(params) !== this.threadId) {
      return
    }
    const turnId = readCodexTurnId(params)
    if (!turnId) {
      return
    }
    const at = this.activeTurnIds.indexOf(turnId)
    if (method === 'turn/started' && at === -1) {
      this.activeTurnIds.push(turnId)
    } else if (method === 'turn/completed' && at !== -1) {
      this.activeTurnIds.splice(at, 1)
      this.releaseTurnEndWaits(turnId)
    }
  }

  /** Resolves once the turn completed or the app-server ended, as upstream's waitForCodexTurnEnd. */
  waitForTurnEnd(turnId: string): Promise<void> {
    if (!this.activeTurnIds.includes(turnId) || this.connection.closed) {
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const end = (): void => {
        this.turnEndWaits.delete(end)
        resolve()
      }
      this.turnEndWaits.set(end, turnId)
    })
  }

  private releaseTurnEndWaits(turnId?: string): void {
    for (const [end, waited] of this.turnEndWaits) {
      if (turnId === undefined || waited === turnId) {
        end()
      }
    }
  }

  /** Names Codex's thread, as `codex resume` lists it. */
  async rename(name: string): Promise<void> {
    await this.connection.request('thread/name/set', { threadId: this.threadId, name })
  }

  close(): Promise<boolean> {
    this.releaseTurnEndWaits()
    return this.connection.close()
  }
}
