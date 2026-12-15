import type {
  CodexAppServerConnection,
  CodexAppServerServerRequest
} from '../codex/app-server/codex-app-server-connection-types'
import {
  readCodexThreadId,
  readCodexTurnId,
  readCodexTurnStatus
} from '../codex/app-server/codex-structured-thread-facts'
import { CodexSubagentExecutions } from '../codex/structured/background-work/codex-subagent-executions'
import type { CodexJournalTranslator } from '../codex/structured/journal/codex-structured-journal-contracts'
import {
  createCodexHistoryTranslator,
  createCodexJournalTranslator
} from '../codex/structured/journal/codex-structured-journal-translation'
import { CodexPromptRegistry } from '../codex/structured/prompts/codex-prompt-registry'
import type { CodexStructuredSessionEvent } from '../codex/structured/session-lifecycle/codex-structured-session-state'
import {
  createCodexDispatchEchoes,
  type CodexDispatchEchoes,
  type CodexTurnEnd
} from '../codex/structured/turns/codex-structured-dispatch-echo'
import type { StructuredAgentSessionEventSink } from '../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import { disposeCodexServerRequest } from './codex-server-requests'

// Upstream stamps receipt time and dispatch order on these before buffering (codex-structured-session-state.ts).
const RECEIPT_TIMED = new Set([
  'turn/started',
  'turn/completed',
  'item/started',
  'item/completed',
  'error'
])
const SEQUENCED = new Set(['turn/started', 'item/started', 'item/completed'])

export type CodexRoutingHooks = {
  /** The thread's model and effort as Codex reports them. */
  onSettings: (model: unknown, effort: unknown) => void
  /** Codex named the thread. */
  onTitle: (title: string) => void
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function turnEnd(params: unknown): CodexTurnEnd {
  const status = readCodexTurnStatus(params)
  return status === 'interrupted'
    ? { status: 'interrupted' }
    : status === 'failed'
      ? { status: 'failed' }
      : { status: 'completed' }
}

/**
 * Upstream's verbatim Codex translator, prompt registry and dispatch echoes, fed as upstream's
 * adapter feeds them (codex-structured-provider-events.ts): every notification and blocking
 * request of the chat's thread becomes a journal row through the sink.
 */
export class CodexSessionRouting {
  readonly prompts = new CodexPromptRegistry()
  readonly echoes: CodexDispatchEchoes = createCodexDispatchEchoes()
  readonly translator: CodexJournalTranslator
  private readonly executions = new CodexSubagentExecutions()
  private primaryThreadId: string | null = null

  constructor(
    private readonly sessionId: string,
    private readonly sink: StructuredAgentSessionEventSink,
    private readonly hooks: CodexRoutingHooks,
    private readonly now: () => number
  ) {
    this.translator = createCodexJournalTranslator(this.translatorDeps())
  }

  private translatorDeps() {
    return {
      sink: this.sink,
      sessionId: this.sessionId,
      localClock: true,
      now: this.now,
      primaryThreadId: () => this.primaryThreadId,
      dispatchEchoes: this.echoes,
      dispatchRequestOrigin: (clientMessageId: string) =>
        this.echoes.requestOrigin(clientMessageId),
      dispatchTurnOpener: (threadId: string, turnId: string) =>
        this.echoes.turnOpener(threadId, turnId),
      subagentExecutions: this.executions,
      bindPromptItemId: (
        itemId: string,
        threadId: string,
        promptKey: string,
        turnId?: string | null
      ) => this.prompts.bindJournalItemId(itemId, threadId, promptKey, turnId ?? undefined),
      clearPromptTurn: (threadId: string, turnId: string) =>
        this.prompts.clearTurn(threadId, turnId),
      onUserMessageEcho: (clientMessageId: string) => void this.echoes.settle(clientMessageId)
    }
  }

  bindThread(threadId: string): void {
    this.primaryThreadId = threadId
  }

  notification(method: string, params: unknown): void {
    const threadId = readCodexThreadId(params) ?? this.primaryThreadId ?? ''
    const primary = threadId === this.primaryThreadId
    const turnId = readCodexTurnId(params)
    if (primary && method === 'thread/settings/updated') {
      const settings = record(record(params)?.threadSettings)
      this.hooks.onSettings(settings?.model, settings?.effort)
    } else if (primary && method === 'thread/status/changed') {
      this.echoes.observeStatus(record(record(params)?.status)?.type === 'active')
    } else if (primary && method === 'thread/name/updated') {
      const name = record(params)?.threadName ?? record(params)?.name
      if (typeof name === 'string' && name.trim()) {
        this.hooks.onTitle(name.trim())
      }
    }
    if (method === 'turn/started' && turnId) {
      this.echoes.opened(threadId, turnId)
    }
    this.handle({
      type: 'notification',
      sessionId: this.sessionId,
      threadId,
      method,
      params,
      ...(RECEIPT_TIMED.has(method) ? { observedAt: this.now() } : {}),
      ...(SEQUENCED.has(method) ? { dispatchSequenceAtReceipt: this.echoes.latestSequence() } : {})
    })
    if (method === 'turn/started' && turnId) {
      this.echoes.published(threadId, turnId)
    } else if (method === 'turn/completed' && turnId) {
      this.echoes.endTurn(threadId, turnId, turnEnd(params))
    }
  }

  serverRequest(
    connection: Pick<CodexAppServerConnection, 'respond' | 'respondWithError'>,
    request: CodexAppServerServerRequest
  ): void {
    const disposition = disposeCodexServerRequest(this.prompts, connection, request)
    const threadId = readCodexThreadId(request.params) ?? this.primaryThreadId ?? ''
    if (disposition.kind === 'responded') {
      this.handle({ type: 'server-request', sessionId: this.sessionId, threadId, ...request })
      return
    }
    const { prompt } = disposition
    const admitted = this.handle({
      type: 'prompt',
      sessionId: this.sessionId,
      threadId: prompt.threadId,
      method: request.method,
      params: request.params,
      codexItemId: prompt.codexItemId,
      promptKey: prompt.promptKey
    })
    if (!admitted) {
      this.prompts.forget(prompt)
      connection.respondWithError(request.id, -32001, 'Orca could not show this request.')
    }
  }

  unhandledFrame(kind: string, payload: unknown): void {
    const threadId = this.primaryThreadId ?? ''
    this.handle({ type: 'provider-frame', sessionId: this.sessionId, threadId, kind, payload })
  }

  /** The app-server ended: open turns and prompts settle as interrupted. */
  ended(reason: string): void {
    this.handle({ type: 'ended', sessionId: this.sessionId, reason, observedAt: this.now() })
    this.prompts.clear()
    this.echoes.clear()
  }

  /** A resumed thread's saved turns, oldest first, as rows through a separate history translator. */
  restore(threadId: string, turns: unknown[]): void {
    const history = createCodexHistoryTranslator({ ...this.translatorDeps(), historyImport: true })
    try {
      history.restoreThread(threadId, { turns } as Parameters<typeof history.restoreThread>[1])
    } finally {
      history.dispose()
    }
  }

  private handle(event: CodexStructuredSessionEvent): boolean {
    return this.translator.handle(event).accepted
  }
}
