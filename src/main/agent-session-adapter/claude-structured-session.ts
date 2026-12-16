import { createHash } from 'node:crypto'
import type { ModelInfo, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentSessionHistoryPage,
  AgentSessionModelCatalogResult,
  AgentSessionSlashCommand,
  AgentSessionSubscribeEvent
} from '../../shared/agent-session/agent-session-wire'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentSessionPromptResponse } from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type {
  ClaudeSdkConnection,
  ClaudeSdkConnectionEnd,
  ClaudeSdkConnectionLaunch,
  ClaudeSdkUserContent
} from '../claude/claude-sdk-connection'
import { AgentSessionJournalStore, type JournalPageRequest } from './agent-session-journal-store'
import { ClaudeSessionOptions } from './claude-session-options'
import { ClaudeToolPrompts, type ToolPromptOutcome } from './claude-tool-prompts'
import { ClaudeSdkJournalProjector } from './claude-sdk-journal-projection'
import { claudeTranscriptRows, type ClaudeTranscriptRecord } from './claude-transcript-history'

export type ClaudeStructuredSessionDeps = {
  open: (
    launch: ClaudeSdkConnectionLaunch,
    handlers: { onMessage: (message: SDKMessage) => void }
  ) => Promise<ClaudeSdkConnection>
  /** Resolves cwd, the pane account's env and the user's CLI at open time, not at create. */
  launch: () => Promise<ClaudeSdkConnectionLaunch>
  now?: () => number
  /** Claude's conversation id from an earlier run; the first open resumes it. */
  resumeFrom?: string | null
  /** Called when Claude names its conversation, so a restart can resume it. */
  onClaudeSession?: (claudeSessionId: string) => void
  /** Model, effort and Fast an earlier run saved; Claude launches with them. */
  picks?: Record<string, string>
  /** Called with every pick the person makes, so a restart keeps it. */
  onPicks?: (picks: Record<string, string>) => void
  /** The account's saved model listing, which a restored chat shows until its Claude restarts. */
  accountModels?: () => Promise<{ models: ModelInfo[]; fetchedAt: number } | null>
}

export type ClaudeStructuredSend = {
  clientMessageId: string
  text: string
  content: ClaudeSdkUserContent
  /** The body as the person sent it, so an attached image shows as one; defaults to `text`. */
  blocks?: AgentJournalMessageItem['blocks']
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
  private readonly prompts: ClaudeToolPrompts
  private readonly options: ClaudeSessionOptions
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
    this.prompts = new ClaudeToolPrompts(
      (rows) => this.publish(rows),
      () => this.projector.currentScope(),
      this.now
    )
    this.options = new ClaudeSessionOptions(this.now, deps.picks)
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

  /** Its Claude process is running or starting; a chat restored from disk has none until used. */
  get processOpen(): boolean {
    return this.opening !== null || this.connection !== null
  }

  private ensureOpen(): Promise<ClaudeSdkConnection> {
    if (this.connection) {
      return Promise.resolve(this.connection)
    }
    this.opening ??= (async () => {
      const launch = await this.deps.launch()
      const connection = await this.deps.open(
        {
          ...launch,
          options: {
            ...launch.options,
            ...this.options.launchOptions(),
            ...(this.deps.resumeFrom ? { resume: this.deps.resumeFrom } : {}),
            canUseTool: this.prompts.canUseTool
          }
        },
        { onMessage: (message) => this.onMessage(message) }
      )
      this.connection = connection
      // Why caught: a CLI too old to list models keeps the picker's static seed.
      void this.options.refreshListing(connection.control).catch(() => {})
      void connection.ended.then((end) => this.onEnd(end))
      return connection
    })()
    return this.opening
  }

  private onMessage(message: SDKMessage): void {
    this.options.observeFastModeState(message as { fast_mode_state?: unknown })
    if (message.type === 'system' && message.subtype === 'init') {
      if (this.providerSessionId !== message.session_id) {
        this.providerSessionId = message.session_id
        this.deps.onClaudeSession?.(message.session_id)
      }
      this.options.observeInit(message)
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
    this.prompts.cancelAll()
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
    this.publish(
      this.projector.userSent(
        input.clientMessageId,
        input.blocks ?? [{ type: 'text', text: input.text }]
      )
    )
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
    this.projector.stopRequested()
    await this.connection.control.interrupt()
    return true
  }

  /** Settles one of Claude's open asks; `expectedRevision` is the row the person saw. */
  respondToPrompt(
    target: { itemId: string; kind: 'approval' | 'question'; expectedRevision: number },
    response: AgentSessionPromptResponse,
    resolvedBy: string
  ): ToolPromptOutcome | 'stale' | 'already-resolved' {
    const item = this.store.item(target.itemId)
    if (!item || item.body.kind !== target.kind) {
      return 'unknown-item'
    }
    if (item.body.resolution.state !== 'pending') {
      return 'already-resolved'
    }
    if (item.revision !== target.expectedRevision) {
      return 'stale'
    }
    return this.prompts.respond(target.itemId, response, resolvedBy)
  }

  async close(): Promise<void> {
    this.prompts.cancelAll()
    // Why caught: a chat whose open failed has nothing to close, and its caller reports that failure.
    const connection = this.connection ?? (await this.opening?.catch(() => null)) ?? null
    if (connection) {
      await connection.close()
    }
    this.emit({ type: 'end' })
    this.listeners.clear()
  }

  /** Shows the saved conversation this chat resumes, unless a turn started while it was read. */
  async restoreHistory(
    read: (claudeSessionId: string) => Promise<ClaudeTranscriptRecord[]>
  ): Promise<void> {
    if (!this.deps.resumeFrom) {
      return
    }
    const records = await read(this.deps.resumeFrom)
    if (this.opening || this.connection) {
      return
    }
    this.publish(claudeTranscriptRows(this.projector, records))
  }

  history(request: JournalPageRequest): AgentSessionHistoryPage {
    return { ...this.store.page(request), working: this.working, fence: this.fence }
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

  /** Applies a model, effort or Fast pick now, or at launch when Claude has not started yet. */
  async setOption(key: string, value: string): Promise<Record<string, string>> {
    const connection = this.connection ?? (this.opening ? await this.opening : null)
    const picks = await this.options.set(connection?.control ?? null, key, value)
    this.deps.onPicks?.(picks)
    return picks
  }

  /** The options, with a restored chat's models listed before its Claude restarts: it is no new
   *  chat, so the window applies its picks to it instead of holding them for a launch. */
  async currentOptions(): Promise<AgentSessionOptionsResult> {
    if (this.deps.resumeFrom && !this.connection && !this.options.hasListing) {
      const listing = await this.deps.accountModels?.().catch(() => null)
      if (listing) {
        this.options.seedListing(listing.models, listing.fetchedAt)
      }
    }
    return this.readOptions()
  }

  readOptions(): AgentSessionOptionsResult {
    // Why resumeFrom: a restored chat has a saved conversation, so its picks apply now, not as a new chat's.
    const started = this.providerSessionId !== null || Boolean(this.deps.resumeFrom)
    return { ...this.options.read(), sessionNeverStarted: !started }
  }

  modelCatalog(): AgentSessionModelCatalogResult {
    return this.options.catalog()
  }

  commandCatalog(): AgentSessionSlashCommand[] | null {
    return this.commands
  }
}
