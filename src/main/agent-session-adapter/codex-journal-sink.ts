import type {
  AgentSessionJournalBatch,
  AgentSessionSubscribeEvent,
  AgentSessionTurnActivity
} from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionContextUsage } from '../../shared/agent-session/conversation-context/agent-session-context-usage'
import { agentJournalItemKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalItemIdentity } from '../../shared/agent-session/journal/agent-session-journal-identity'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalItemBody,
  type AgentJournalRenderItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnScope } from '../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type {
  StructuredAgentSessionEventSink,
  StructuredAgentSessionItemAppendOptions,
  StructuredAgentSessionItemCommitted,
  StructuredAgentSessionLiveTextSource,
  StructuredAgentSessionSinkAdmission
} from '../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import {
  journalLifecycleMutationItemId,
  type JournalLifecycleIdentityMutationInput
} from '../native-chat/agent-session-journal/writing/journal-lifecycle-mutation'
import type { AgentSessionJournalStore } from './agent-session-journal-store'

const ACCEPTED: StructuredAgentSessionSinkAdmission = { accepted: true }

/** What the sink hands its chat: a written batch, or a change to the turn's live state. */
export type CodexJournalPublication = {
  batch?: AgentSessionJournalBatch
  activity?: AgentSessionTurnActivity | null
  contextUsage?: AgentSessionContextUsage | null
}

/** A publication as the batch event its chat's subscribers read; no batch carries the cursor alone. */
export function codexBatchEvent(
  chat: { sessionId: string; fence: number; working: boolean; store: AgentSessionJournalStore },
  publication: CodexJournalPublication
): AgentSessionSubscribeEvent {
  return {
    type: 'batch',
    sessionId: chat.sessionId,
    batch: publication.batch ?? {
      cursor: chat.store.cursor,
      items: [],
      removedItemIds: [],
      submissions: []
    },
    fence: chat.fence,
    working: chat.working,
    ...('activity' in publication ? { activity: publication.activity } : {}),
    ...('contextUsage' in publication ? { contextUsage: publication.contextUsage } : {})
  }
}

/**
 * Upstream's verbatim Codex journal translator writes through this sink into the port's in-memory
 * journal. It offers no writer-resolved writes, so the translator appends the rows it computed.
 */
export class CodexJournalSink {
  private readonly liveSources = new Set<StructuredAgentSessionLiveTextSource>()
  private closed = false

  constructor(
    private readonly store: AgentSessionJournalStore,
    private readonly publication: (publication: CodexJournalPublication) => void
  ) {}

  close(): void {
    this.closed = true
    this.liveSources.clear()
  }

  private write(
    itemId: string,
    body: AgentJournalItemBody,
    turnScope: AgentJournalTurnScope,
    onCommitted?: StructuredAgentSessionItemCommitted
  ): StructuredAgentSessionSinkAdmission {
    if (this.closed) {
      return { accepted: false, reason: 'closed' }
    }
    const batch = this.store.write([{ itemId, body, turnScope }])
    if (batch) {
      this.publication({ batch })
      const written = this.store.item(itemId)
      if (written && onCommitted) {
        onCommitted(written, this.store.epoch)
      }
    }
    return ACCEPTED
  }

  private remove(itemIds: string[]): StructuredAgentSessionSinkAdmission {
    if (this.closed) {
      return { accepted: false, reason: 'closed' }
    }
    const batch = this.store.remove(itemIds)
    if (batch) {
      this.publication({ batch })
    }
    return ACCEPTED
  }

  private appendItem = (
    identity: AgentJournalItemIdentity,
    body: AgentJournalItemBody,
    options: StructuredAgentSessionItemAppendOptions,
    onCommitted?: StructuredAgentSessionItemCommitted
  ): StructuredAgentSessionSinkAdmission =>
    this.write(agentJournalItemKey(identity), body, this.scopeOf(identity, options), onCommitted)

  /** A revision keeps the scope its row was created with. */
  private scopeOf(
    identity: AgentJournalItemIdentity,
    options: StructuredAgentSessionItemAppendOptions
  ): AgentJournalTurnScope {
    return this.store.item(agentJournalItemKey(identity))?.turnScope ?? options.turnScope
  }

  private lifecycleBatch = (
    _settlementId: string,
    mutations: readonly JournalLifecycleIdentityMutationInput[]
  ): StructuredAgentSessionSinkAdmission => {
    for (const mutation of mutations) {
      const itemId = journalLifecycleMutationItemId(mutation)
      const admission =
        mutation.kind === 'tombstone'
          ? this.remove([itemId])
          : this.write(
              itemId,
              mutation.body,
              this.store.item(itemId)?.turnScope ?? mutation.turnScope
            )
      if (!admission.accepted) {
        return admission
      }
    }
    return ACCEPTED
  }

  /** Streamed text the translator holds: rows read now and saved as the current revision. */
  private publishLiveText = (): StructuredAgentSessionSinkAdmission => {
    for (const source of this.liveSources) {
      for (const row of source.read(this.store.epoch)) {
        this.writeLive(row)
      }
    }
    return ACCEPTED
  }

  private writeLive(row: AgentJournalRenderItem): void {
    const saved = this.store.item(row.itemId)
    if (saved && JSON.stringify(saved.body) === JSON.stringify(row.body)) {
      return
    }
    this.write(
      row.itemId,
      row.body,
      saved?.turnScope ?? row.turnScope ?? AGENT_JOURNAL_THREAD_SCOPE
    )
  }

  readonly sink: StructuredAgentSessionEventSink = {
    appendItem: (identity, body, options, onCommitted) =>
      void this.appendItem(identity, body, options, onCommitted),
    tryAppendItem: this.appendItem,
    appendTombstone: (identity) => void this.remove([agentJournalItemKey(identity)]),
    tryAppendTombstone: (identity) => this.remove([agentJournalItemKey(identity)]),
    appendLifecycleBatch: this.lifecycleBatch,
    tryAppendLifecycleBatch: this.lifecycleBatch,
    publish: () => void this.publishLiveText(),
    tryPublish: this.publishLiveText,
    publishLiveText: this.publishLiveText,
    bindLiveText: (source) => {
      this.liveSources.add(source)
      return () => {
        source.flush()
        this.liveSources.delete(source)
      }
    },
    journalEpoch: () => this.store.epoch,
    setActivity: (activity) => this.publication({ activity }),
    setContextUsage: (contextUsage) => this.publication({ contextUsage })
  }
}
