// Ours at upstream's path (ORCA-1728): the sink members upstream's verbatim Codex journal writes
// through. Our Codex session implements it over the port's in-memory journal store.
import type { JournalItemEcho } from '../../agent-session-journal/projection/journal-item-echo'
import type {
  AgentJournalItemBody,
  AgentJournalProducerLinkage,
  AgentJournalRenderItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalTurnScope } from '../../../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type {
  AgentSessionPromptSuggestion,
  AgentSessionTurnActivity
} from '../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionContextUsage } from '../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { JournalLifecycleIdentityMutationInput } from '../../agent-session-journal/writing/journal-lifecycle-mutation'
import type { JournalTimelineView } from '../../agent-session-journal/writing/journal-timeline-view'

export type StructuredAgentSessionSinkAdmission =
  | { accepted: true }
  | { accepted: false; reason: 'backpressure' | 'failed' | 'closed' }

/** Omitted producer linkage means session/root agent. */
export type StructuredAgentSessionAppendOptions = AgentJournalProducerLinkage & {
  lifecycle?: boolean
  observedAt?: number
}

export type StructuredAgentSessionPublishOptions = Pick<
  StructuredAgentSessionAppendOptions,
  'lifecycle'
> & {
  coalescingKey?: string
}

/** Creation fixes turn scope; revisions keep it. */
export type StructuredAgentSessionItemAppendOptions = StructuredAgentSessionAppendOptions & {
  echoOf?: JournalItemEcho['echoOf']
  turnScope: AgentJournalTurnScope
  /** A later child execution assumes this reusable row. */
  executes?: true
}

export type StructuredAgentSessionRevisionOptions = StructuredAgentSessionItemAppendOptions

/** Who a live read is for. */
export type LiveTextReaders = {
  appends: boolean
  shown?: boolean
  groups?: readonly LiveTextReaders[]
  awaitsBase?: (itemId: string) => boolean
  takes?: (itemId: string) => boolean
}

/** The row as written, so live text can reuse its placement without saving. */
export type StructuredAgentSessionItemCommitted = (
  item: AgentJournalRenderItem,
  epoch: string
) => void

/** A source of streamed text the sink reads when it publishes. */
export type StructuredAgentSessionLiveTextSource = {
  read(epoch: string, readers?: LiveTextReaders): readonly AgentJournalRenderItem[]
  /** Absent for display-only rows, whose text their owner's own source reports. */
  has?(epoch: string): boolean
  flush(): void
  deferrable?: true
}

/** What a resolved write did at the writer. */
export type JournalStepOutcome =
  | { kind: 'committed'; wrote: boolean; stopped?: true }
  | {
      kind: 'dropped'
      reason?: 'turn-settled' | 'item-settled'
      turnItemId?: string
      stopped?: true
    }

/**
 * Upstream's writer-resolved writes: the row is decided against the saved journal at the write
 * position. Our in-memory sink does not offer them, so the verbatim translator takes its fallback
 * of appending the row it computed; their inputs stay opaque here.
 */
type WriterResolution = unknown

export type StructuredAgentSessionEventSink = {
  bindLiveText?(source: StructuredAgentSessionLiveTextSource): () => void
  publishLiveText?(): StructuredAgentSessionSinkAdmission
  appendItem(
    identity: AgentJournalItemIdentity,
    body: AgentJournalItemBody,
    options: StructuredAgentSessionItemAppendOptions,
    onCommitted?: StructuredAgentSessionItemCommitted
  ): void
  appendTombstone(
    identity: AgentJournalItemIdentity,
    options?: StructuredAgentSessionAppendOptions
  ): void
  tryAppendTombstone?(
    identity: AgentJournalItemIdentity,
    options?: StructuredAgentSessionAppendOptions
  ): StructuredAgentSessionSinkAdmission
  publish(options?: StructuredAgentSessionPublishOptions): void
  tryAppendItem?(
    identity: AgentJournalItemIdentity,
    body: AgentJournalItemBody,
    options: StructuredAgentSessionItemAppendOptions,
    onCommitted?: StructuredAgentSessionItemCommitted
  ): StructuredAgentSessionSinkAdmission
  tryReviseResolvedItem?(
    reservedBytes: number,
    resolution: WriterResolution,
    options: StructuredAgentSessionRevisionOptions,
    onOutcome?: (outcome: JournalStepOutcome) => void
  ): StructuredAgentSessionSinkAdmission
  tryReviseResolvedItemAndPublish?(
    reservedBytes: number,
    resolution: WriterResolution,
    options: StructuredAgentSessionRevisionOptions,
    onOutcome?: (outcome: JournalStepOutcome) => void
  ): StructuredAgentSessionSinkAdmission
  tryAppendLifecycleTransition?(
    identitySizeBound: AgentJournalItemIdentity,
    resolution: WriterResolution,
    options: StructuredAgentSessionItemAppendOptions
  ): StructuredAgentSessionSinkAdmission
  tryAppendTransition?(transition: WriterResolution): StructuredAgentSessionSinkAdmission
  journalEpoch?(): string | null
  /** The journal as written so far, for writers that revise a row at its position. */
  timelineView?(): JournalTimelineView | null
  appendLifecycleBatch?(
    settlementId: string,
    mutations: readonly JournalLifecycleIdentityMutationInput[],
    options?: StructuredAgentSessionAppendOptions
  ): StructuredAgentSessionSinkAdmission | void
  tryAppendLifecycleBatch?(
    settlementId: string,
    mutations: readonly JournalLifecycleIdentityMutationInput[],
    options?: StructuredAgentSessionAppendOptions
  ): StructuredAgentSessionSinkAdmission
  tryPublish?(options?: StructuredAgentSessionPublishOptions): StructuredAgentSessionSinkAdmission
  setActivity?: (activity: AgentSessionTurnActivity | null) => void
  setPromptSuggestion?: (suggestion: AgentSessionPromptSuggestion | null) => void
  setContextUsage?: (contextUsage: AgentSessionContextUsage | null) => void
}
