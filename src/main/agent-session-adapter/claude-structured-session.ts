import { createHash } from 'node:crypto'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentSessionHistoryPage,
  AgentSessionSlashCommand,
  AgentSessionSubscribeEvent
} from '../../shared/agent-session/agent-session-wire'
import type { AgentJournalSubmission } from '../../shared/agent-session/journal/agent-session-journal-types'
import type {
  ClaudeSdkConnection,
  ClaudeSdkConnectionEnd,
  ClaudeSdkConnectionLaunch,
  ClaudeSdkUserContent
} from '../claude/claude-sdk-connection'
import { AgentSessionJournalStore, type JournalPageRequest } from './agent-session-journal-store'
import {
  ClaudeApprovalPrompts,
  type ApprovalResponse,
  type ApprovalResponseOutcome
} from './claude-approval-prompts'
import { ClaudeSdkJournalProjector } from './claude-sdk-journal-projection'

export type ClaudeStructuredSessionDeps = {
  open: (
    launch: ClaudeSdkConnectionLaunch,
    handlers: { onMessage: (message: SDKMessage) => void }
  ) => Promise<ClaudeSdkConnection>
  /** Resolves cwd, the pane account's env and the user's CLI at open time, not at create. */
  launch: () => Promise<ClaudeSdkConnectionLaunch>
  now?: () => number
}

export type ClaudeStructuredSend = {
  clientMessageId: string
  text: string
  content: ClaudeSdkUserContent
}

type Listener = (event: AgentSessionSubscribeEvent) => void

function slashCommandsOf(names: readonly string[]): AgentSessionSlashCommand[] {
  return names.map((name) => ({ name, kind: 'command', kindUnspecified: true }))
}

/** One structured Claude chat: its SDK connection, journal and subscribers. */
export class ClaudeStructuredSession {
  readonly store: AgentSessionJournalStore
  readonly fence = 1
  private readonly projector: ClaudeSdkJournalProjector
  private readonly approvals: ClaudeApprovalPrompts
  private readonly listeners = new Set<Listener>()
  private readonly now: () => number
  private connection: ClaudeSdkConnection | null = null
  private opening: Promise<ClaudeSdkConnection> | null = null
  private commands: AgentSessionSlashCommand[] | null = null
  private providerSessionId: string | null = null
  private end: ClaudeSdkConnectionEnd | null = null

  constructor(
    readonly sessionId: string,
    private readonly deps: ClaudeStructuredSessionDeps
  ) {
    this.now = deps.now ?? Date.now
    this.store = new AgentSessionJournalStore(sessionId, this.now)
    this.projector = new ClaudeSdkJournalProjector(this.now)
    this.approvals = new ClaudeApprovalPrompts(
      (rows) => this.publish(rows),
      () => this.projector.currentScope(),
      this.now
    )
  }

  get claudeSessionId(): string | null {
    return this.providerSessionId
  }

  get working(): boolean {
    return this.projector.openTurnItemId !== null
  }

  get ended(): ClaudeSdkConnectionEnd | null {
    return this.end
  }

  private ensureOpen(): Promise<ClaudeSdkConnection> {
    if (this.connection) {
      return Promise.resolve(this.connection)
    }
    this.opening ??= (async () => {
      const launch = await this.deps.launch()
      const connection = await this.deps.open(
        { ...launch, options: { ...launch.options, canUseTool: this.approvals.canUseTool } },
        { onMessage: (message) => this.onMessage(message) }
      )
      this.connection = connection
      void connection.ended.then((end) => this.onEnd(end))
      return connection
    })()
    return this.opening
  }

  private onMessage(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'init') {
      this.providerSessionId = message.session_id
      this.commands = slashCommandsOf(message.slash_commands)
      this.emit({
        type: 'batch',
        sessionId: this.sessionId,
        batch: this.emptyBatch(),
        commands: this.commands
      })
    }
    this.publish(this.projector.project(message))
  }

  private onEnd(end: ClaudeSdkConnectionEnd): void {
    this.end = end
    this.connection = null
    this.opening = null
    this.approvals.cancelAll()
    this.publish(this.projector.interrupted())
  }

  private emptyBatch() {
    return { cursor: this.store.cursor, items: [], removedItemIds: [], submissions: [] }
  }

  private publish(rows: Parameters<AgentSessionJournalStore['write']>[0]): void {
    const batch = this.store.write(rows)
    if (batch) {
      this.emit({
        type: 'batch',
        sessionId: this.sessionId,
        batch,
        fence: this.fence,
        working: this.working
      })
    }
  }

  private emit(event: AgentSessionSubscribeEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  async send(input: ClaudeStructuredSend): Promise<AgentJournalSubmission> {
    const existing = this.store.submission(input.clientMessageId)
    if (existing) {
      return existing
    }
    const steering = this.working
    const submission: AgentJournalSubmission = {
      clientMessageId: input.clientMessageId,
      fence: this.fence,
      payloadFingerprint: createHash('sha256').update(input.text).digest('hex'),
      dispatchState: 'accepted',
      providerItemId: null,
      reason: null,
      submittedAt: this.now(),
      resolvedAt: this.now()
    }
    this.publish(this.projector.userSent(input.clientMessageId, input.text))
    const batch = this.store.recordSubmission(submission)
    this.emit({ type: 'batch', sessionId: this.sessionId, batch, fence: this.fence })
    const connection = await this.ensureOpen()
    // Why `next`: a message sent during a turn joins it at the next step, as upstream steers.
    connection.sendContent(input.content, steering ? 'next' : undefined)
    return this.store.submission(input.clientMessageId) ?? submission
  }

  async cancel(): Promise<boolean> {
    if (!this.connection || !this.working) {
      return false
    }
    await this.connection.control.interrupt()
    return true
  }

  /** Settles a pending tool approval; `expectedRevision` is the row the person saw. */
  respondToApproval(
    response: ApprovalResponse & { expectedRevision: number },
    resolvedBy: string
  ): ApprovalResponseOutcome | 'stale' | 'already-resolved' {
    const item = this.store.item(response.itemId)
    if (!item || item.body.kind !== 'approval') {
      return 'unknown-item'
    }
    if (item.body.resolution.state !== 'pending') {
      return 'already-resolved'
    }
    if (item.revision !== response.expectedRevision) {
      return 'stale'
    }
    return this.approvals.respond(response, resolvedBy)
  }

  async close(): Promise<void> {
    this.approvals.cancelAll()
    const connection = this.connection ?? (this.opening ? await this.opening : null)
    if (connection) {
      await connection.close()
    }
    this.emit({ type: 'end' })
    this.listeners.clear()
  }

  history(request: JournalPageRequest): AgentSessionHistoryPage {
    return { ...this.store.page(request), working: this.working }
  }

  /** Sends the current state first, then every later batch, until the returned function runs. */
  subscribe(listener: Listener, limit: number): () => void {
    listener({
      type: 'snapshot',
      sessionId: this.sessionId,
      page: this.history({ direction: 'tail', limit }),
      fence: this.fence,
      commands: this.commands
    })
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  commandCatalog(): AgentSessionSlashCommand[] | null {
    return this.commands
  }
}
