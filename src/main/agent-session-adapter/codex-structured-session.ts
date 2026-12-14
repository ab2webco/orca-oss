import type { AgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type {
  AgentSessionHistoryPage,
  AgentSessionModelCatalogResult,
  AgentSessionSlashCommand,
  AgentSessionSubscribeEvent
} from '../../shared/agent-session/agent-session-wire'
import type {
  AgentJournalSkillRef,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentSessionPromptResponse } from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { CodexAppServerLaunch } from '../codex/app-server/codex-app-server-connection'
import { AgentSessionJournalStore, type JournalPageRequest } from './agent-session-journal-store'
import {
  CodexJournalSink,
  codexBatchEvent,
  type CodexJournalPublication
} from './codex-journal-sink'
import { answerCodexSessionPrompt, type CodexPromptOutcome } from './codex-session-prompts'
import { CodexSessionOptions, codexSessionOptionsResult } from './codex-session-options'
import { CodexSessionRouting } from './codex-session-routing'
import type { CodexSendBlock } from './codex-server-requests'
import { codexSendRecords, sendCodexTurn } from './codex-session-turns'
import { compactCodexThread } from './codex-session-compact'
import { CodexSessionCommands } from './codex-session-skills'
import type { AgentSessionConversationCommandResult } from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import { CodexThreadConnection, type OpenCodexConnection } from './codex-thread-connection'
import { readCodexThreadTurns } from './codex-thread-history'

export type CodexStructuredSessionDeps = {
  open: OpenCodexConnection
  /** Resolves the CLI, cwd and the account home at each open, so an account switch takes effect. */
  launch: () => Promise<CodexAppServerLaunch> | CodexAppServerLaunch
  now?: () => number
  /** Codex's thread from an earlier run; the first open resumes it. */
  resumeFrom?: string | null
  /** Called when Codex names the thread, so a restart can resume it. */
  onThread?: (threadId: string) => void
  /** Called when Codex names the conversation. */
  onTitle?: (title: string) => void
  /** False for a chat pinned to one account: an account switch leaves it where it is. */
  followsAccountSelection?: boolean
}

/** A send; a caller with only the shown text (as Claude's sends carry) gets it as one block. */
export type CodexStructuredSend = {
  clientMessageId: string
  blocks?: readonly CodexSendBlock[]
  text?: string
  /** Skills picked from the `/` menu; Codex loads each one its `$name` names in the text. */
  skills?: readonly AgentJournalSkillRef[]
}

type Listener = (event: AgentSessionSubscribeEvent) => void

/** One structured Codex chat: its app-server thread, journal and subscribers. */
export class CodexStructuredSession {
  readonly agent = 'codex' as const
  readonly store: AgentSessionJournalStore
  readonly fence = 1
  private readonly sink: CodexJournalSink
  private readonly routing: CodexSessionRouting
  private readonly options: CodexSessionOptions
  private readonly commands = new CodexSessionCommands()
  private readonly listeners = new Set<Listener>()
  private readonly now: () => number
  private thread: CodexThreadConnection | null = null
  private opening: Promise<CodexThreadConnection> | null = null
  private threadId: string | null
  private permissionMode: AgentChatPermissionMode = 'ask'
  private sending = 0
  private historyRead: Promise<void> | null = null
  /** Set by an account switch that found the chat mid-turn; its next send reopens. */
  private accountSwitched = false

  constructor(
    readonly sessionId: string,
    private readonly deps: CodexStructuredSessionDeps
  ) {
    this.now = deps.now ?? Date.now
    this.threadId = deps.resumeFrom ?? null
    this.store = new AgentSessionJournalStore(sessionId, this.now)
    this.sink = new CodexJournalSink(this.store, (publication) => this.publish(publication))
    this.options = new CodexSessionOptions(this.now)
    this.routing = new CodexSessionRouting(
      sessionId,
      this.sink.sink,
      {
        onSettings: (model, effort) => this.options.observeReported(model, effort),
        onTitle: (title) => this.deps.onTitle?.(title)
      },
      this.now
    )
  }

  /** Codex's own id for this conversation, once a thread opened. */
  get providerSessionId(): string | null {
    return this.threadId
  }

  get working(): boolean {
    return this.sending > 0 || (this.thread?.activeTurnIds.length ?? 0) > 0
  }

  private ensureOpen(): Promise<CodexThreadConnection> {
    if (this.thread) {
      return Promise.resolve(this.thread)
    }
    this.opening ??= this.openThread().finally(() => {
      this.opening = null
    })
    return this.opening
  }

  private async openThread(): Promise<CodexThreadConnection> {
    const launch = await this.deps.launch()
    const { thread, opened } = await CodexThreadConnection.open({
      open: this.deps.open,
      launch,
      resumeThreadId: this.threadId,
      permissionMode: this.permissionMode,
      ...(this.options.turnOptions().model ? { model: this.options.turnOptions().model } : {}),
      events: {
        onNotification: (method, params) => this.routing.notification(method, params),
        onServerRequest: (request) => this.routing.serverRequest(thread.connection, request),
        onUnhandledFrame: (kind, payload) => this.routing.unhandledFrame(kind, payload),
        onEnded: (error) => this.onEnded(thread, error)
      }
    })
    this.thread = thread
    this.routing.bindThread(opened.threadId)
    this.options.observeReported(opened.model, opened.effort)
    if (this.threadId !== opened.threadId) {
      this.threadId = opened.threadId
      this.deps.onThread?.(opened.threadId)
    }
    // Why caught: an account whose catalog fails keeps the picker's static seed.
    void this.options.refreshListing(thread.connection).catch(() => {})
    void this.commands.refresh(thread.connection, launch.cwd).catch(() => {})
    return thread
  }

  private onEnded(thread: CodexThreadConnection, error: Error): void {
    if (this.thread !== thread) {
      return
    }
    this.thread = null
    this.routing.ended(error.message)
    this.publish({})
  }

  private publish(publication: CodexJournalPublication): void {
    this.emit(codexBatchEvent(this, publication))
  }

  private emit(event: AgentSessionSubscribeEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  async send(input: CodexStructuredSend): Promise<AgentJournalSubmission> {
    const existing = this.store.submission(input.clientMessageId)
    if (existing) {
      return existing
    }
    const blocks = input.blocks ?? [{ type: 'text' as const, text: input.text ?? '' }]
    const { submission, userRow } = codexSendRecords(
      input.clientMessageId,
      blocks,
      this.fence,
      this.now(),
      input.skills
    )
    this.sending += 1
    try {
      this.publish({ batch: this.store.write([userRow]) ?? undefined })
      this.publish({ batch: this.store.recordSubmission(submission) })
      if (this.accountSwitched && !this.thread?.runningTurnId) {
        await this.release()
      }
      const thread = await this.ensureOpen()
      const ran = await sendCodexTurn({
        thread,
        echoes: this.routing.echoes,
        clientMessageId: input.clientMessageId,
        blocks,
        skills: input.skills ?? [],
        permissionMode: this.permissionMode,
        turnOptions: this.options.turnOptions(),
        reported: this.options.reportedSettings(),
        now: this.now
      })
      this.options.applied(ran)
    } finally {
      this.sending -= 1
      this.publish({})
    }
    return this.store.submission(input.clientMessageId) ?? submission
  }

  /** `/compact`: Codex compacts the thread in a turn of its own, which Stop interrupts. */
  compact(clientMessageId: string): Promise<AgentSessionConversationCommandResult> {
    return compactCodexThread({
      open: this.threadId ? () => this.ensureOpen() : null,
      store: this.store,
      routing: this.routing,
      clientMessageId,
      fence: this.fence,
      now: this.now,
      published: (batch) => this.publish({ batch })
    })
  }

  async cancel(): Promise<boolean> {
    const turnId = this.thread?.runningTurnId
    if (!this.thread || !turnId) {
      return false
    }
    await this.thread.connection.request('turn/interrupt', {
      threadId: this.thread.threadId,
      turnId
    })
    return true
  }

  /** Settles one of Codex's open asks; `expectedRevision` is the row the person saw. */
  respondToPrompt(
    target: { itemId: string; kind: 'approval' | 'question'; expectedRevision: number },
    response: AgentSessionPromptResponse,
    resolvedBy: string
  ): CodexPromptOutcome {
    return answerCodexSessionPrompt({
      store: this.store,
      routing: this.routing,
      connection: this.thread?.connection ?? null,
      target,
      response,
      resolvedBy,
      now: this.now,
      published: (batch) => this.publish({ batch })
    })
  }

  /**
   * After the account selection changed: an idle chat lets its app-server go now and a busy one at
   * its next send, so that turn resumes the thread on the account now selected.
   */
  async releaseForAccountSwitch(): Promise<boolean> {
    if (this.deps.followsAccountSelection === false || !this.thread) {
      return false
    }
    if (this.working) {
      this.accountSwitched = true
      return false
    }
    return this.release()
  }

  private async release(): Promise<boolean> {
    const thread = this.thread
    if (!thread) {
      return false
    }
    this.accountSwitched = false
    this.thread = null
    await thread.close()
    return true
  }

  async close(): Promise<void> {
    const thread = this.thread ?? (await this.opening?.catch(() => null)) ?? null
    this.thread = null
    if (thread) {
      await thread.close()
    }
    this.sink.close()
    this.emit({ type: 'end' })
    this.listeners.clear()
  }

  /** Shows a resumed thread's saved turns, once, before its first turn here. */
  restoreHistory(): Promise<void> {
    if (!this.threadId || this.store.cursor.sequence > 0) {
      return Promise.resolve()
    }
    this.historyRead ??= (async () => {
      const thread = await this.ensureOpen()
      const turns = await readCodexThreadTurns(thread.connection, thread.threadId)
      if (this.store.cursor.sequence === 0) {
        this.routing.restore(thread.threadId, turns)
      }
    })()
    return this.historyRead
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
      commands: this.commands.catalog()
    })
    this.listeners.add(listener)
    // Why caught: an unreadable history leaves the chat empty, and it still resumes on send.
    void this.restoreHistory().catch(() => {})
    return () => this.listeners.delete(listener)
  }

  /** Model and effort apply from the next turn, as Codex takes them; permission from the next open. */
  async setOption(key: string, value: string): Promise<Record<string, string>> {
    if (key === 'permissionMode') {
      this.permissionMode = value === 'auto' || value === 'full-access' ? value : 'ask'
      return { ...this.options.values(), permissionMode: this.permissionMode }
    }
    return this.options.set(key, value)
  }

  /** Codex lists an account's models once its app-server runs, so there is nothing to seed first. */
  currentOptions(): Promise<AgentSessionOptionsResult> {
    return Promise.resolve(this.readOptions())
  }

  readOptions(): AgentSessionOptionsResult {
    return codexSessionOptionsResult(this.options.read(), this.permissionMode, !this.threadId)
  }

  modelCatalog(): AgentSessionModelCatalogResult {
    return this.options.catalog()
  }

  commandCatalog(): AgentSessionSlashCommand[] | null {
    return this.commands.catalog()
  }

  /** Names the Codex thread as the person named the chat. */
  async renameThread(name: string): Promise<void> {
    await this.thread?.rename(name)
  }
}
