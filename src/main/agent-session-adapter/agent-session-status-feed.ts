import type {
  AgentSessionStatusEvent,
  AgentSessionStatusSummary,
  AgentSessionSubscribeEvent
} from '../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { claudeSessionIdOf } from './structured-chat-session'
import {
  agentSessionTabs,
  hasDefaultAgentSessionTabTitle,
  type AgentSessionTabInventory
} from './agent-session-tab-inventory'
import {
  claudeStructuredSessions,
  type ClaudeStructuredSessionRegistry
} from './claude-structured-session-registry'
import {
  localChatScope,
  turnEdges,
  type PendingPromptKind,
  type TurnEdgeEvent
} from './agent-session-turn-edges'

const PROMPT_PREVIEW_LENGTH = 200
const TITLE_RETRY_MS = 5_000
const STATUS_HISTORY_LIMIT = 500

export type ReadClaudeTitle = (claudeSessionId: string) => Promise<string | null>

type ChatTrack = {
  latestPrompt: string
  lastAssistantMessage: string | null
  pendingPrompts: Map<string, PendingPromptKind>
  runningTurns: Set<string>
  updatedAt: number
  published: string | null
  stop: () => void
}

function messageText(item: AgentJournalRenderItem): string {
  const body = item.body
  if (body.kind !== 'message') {
    return ''
  }
  return body.blocks
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
    .trim()
    .slice(0, PROMPT_PREVIEW_LENGTH)
}

/**
 * Upstream's agentSession.subscribeStatus for this host's Claude chats: each chat's working,
 * attention or idle state, its newest prompt, and the name Claude saved for its conversation.
 */
export class AgentSessionStatusFeed {
  private readonly tracks = new Map<string, ChatTrack>()
  private readonly listeners = new Set<(event: AgentSessionStatusEvent) => void>()
  private readonly titling = new Set<string>()
  private readonly edgeListeners = new Map<(event: TurnEdgeEvent) => void, boolean>()
  private stopInventory: (() => void) | null = null

  constructor(
    private readonly readTitle: ReadClaudeTitle,
    private readonly registry: ClaudeStructuredSessionRegistry = claudeStructuredSessions,
    private readonly tabs: AgentSessionTabInventory = agentSessionTabs,
    private readonly now: () => number = Date.now,
    private readonly retryDelayMs: number = TITLE_RETRY_MS
  ) {}

  start(): void {
    if (this.stopInventory) {
      return
    }
    this.stopInventory = this.tabs.onChanged(() => this.sync())
    this.sync()
  }

  summaries(): AgentSessionStatusSummary[] {
    return [...this.tracks.keys()].flatMap((sessionId) => this.summary(sessionId) ?? [])
  }

  subscribe(listener: (event: AgentSessionStatusEvent) => void): () => void {
    this.start()
    listener({ type: 'snapshot', sessions: this.summaries() })
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Turn ends and, with `includePrompts`, newly waiting prompts, from now on: no snapshot, no replay. */
  subscribeEdges(listener: (event: TurnEdgeEvent) => void, includePrompts: boolean): () => void {
    this.start()
    this.edgeListeners.set(listener, includePrompts)
    return () => this.edgeListeners.delete(listener)
  }

  private emit(event: AgentSessionStatusEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  private sync(): void {
    const removed: string[] = []
    for (const [sessionId, track] of this.tracks) {
      if (!this.tabs.record(sessionId) || !this.registry.get(sessionId)) {
        track.stop()
        this.tracks.delete(sessionId)
        removed.push(sessionId)
      }
    }
    if (removed.length > 0) {
      this.emit({ type: 'removed', sessionIds: removed })
    }
    for (const record of this.tabs.saved()) {
      if (this.tracks.has(record.sessionId)) {
        this.publish(record.sessionId)
      } else {
        this.track(record.sessionId)
      }
    }
  }

  private track(sessionId: string): void {
    const session = this.registry.get(sessionId)
    if (!session) {
      return
    }
    const track: ChatTrack = {
      latestPrompt: '',
      lastAssistantMessage: null,
      pendingPrompts: new Map(),
      runningTurns: new Set(),
      updatedAt: this.now(),
      published: null,
      stop: () => {}
    }
    this.tracks.set(sessionId, track)
    track.stop = session.subscribe((event) => this.observe(sessionId, event), STATUS_HISTORY_LIMIT)
    this.nameFromTranscript(sessionId, false)
  }

  private observe(sessionId: string, event: AgentSessionSubscribeEvent): void {
    const track = this.tracks.get(sessionId)
    if (!track) {
      return
    }
    const items =
      event.type === 'snapshot'
        ? event.page.items
        : event.type === 'batch'
          ? (event.batch?.items ?? [])
          : []
    let turnEnded = false
    const runningBefore = new Set(track.runningTurns)
    const pendingBefore = new Map(track.pendingPrompts)
    for (const item of items) {
      const body = item.body
      if (body.kind === 'message' && body.role === 'user') {
        track.latestPrompt = messageText(item)
      } else if (body.kind === 'message' && body.role === 'assistant') {
        track.lastAssistantMessage = messageText(item) || track.lastAssistantMessage
      } else if (body.kind === 'approval' || body.kind === 'question') {
        if (body.resolution.state === 'pending') {
          track.pendingPrompts.set(item.itemId, body.kind)
        } else {
          track.pendingPrompts.delete(item.itemId)
        }
      } else if (body.kind === 'turn' && body.state === 'running') {
        track.runningTurns.add(item.itemId)
      } else if (body.kind === 'turn') {
        track.runningTurns.delete(item.itemId)
        turnEnded = true
      }
    }
    this.publish(sessionId)
    if (event.type === 'batch' && event.batch && this.edgeListeners.size > 0) {
      this.emitEdges(
        turnEdges({
          sessionId,
          scope: localChatScope(this.tabs.record(sessionId)?.worktreeId ?? ''),
          cursor: event.batch.cursor,
          items,
          runningBefore,
          pendingBefore,
          pendingAfter: track.pendingPrompts,
          now: this.now()
        })
      )
    }
    if (turnEnded) {
      this.nameFromTranscript(sessionId, true)
    }
  }

  private emitEdges(edges: TurnEdgeEvent[]): void {
    for (const edge of edges) {
      for (const [listener, includePrompts] of this.edgeListeners) {
        if (edge.type === 'completion' || includePrompts) {
          listener(edge)
        }
      }
    }
  }

  /** Reads the name Claude saved once the chat has none; Claude may write it just after a turn. */
  private nameFromTranscript(sessionId: string, retry: boolean): void {
    const record = this.tabs.record(sessionId)
    const claudeSessionId =
      claudeSessionIdOf(this.registry.get(sessionId)) ?? record?.providerSessionId
    if (
      !record ||
      !hasDefaultAgentSessionTabTitle(record) ||
      record.titleSource === 'user' ||
      !claudeSessionId
    ) {
      return
    }
    if (this.titling.has(sessionId)) {
      return
    }
    this.titling.add(sessionId)
    void this.readTitle(claudeSessionId)
      .catch(() => null)
      .then((title) => {
        this.titling.delete(sessionId)
        if (title && this.tracks.has(sessionId)) {
          this.tabs.update(sessionId, { title })
        } else if (retry && this.tracks.has(sessionId)) {
          setTimeout(() => this.nameFromTranscript(sessionId, false), this.retryDelayMs).unref?.()
        }
      })
  }

  private summary(sessionId: string): AgentSessionStatusSummary | null {
    const track = this.tracks.get(sessionId)
    const record = this.tabs.record(sessionId)
    const session = this.registry.get(sessionId)
    if (!track || !record || !session) {
      return null
    }
    const status =
      track.pendingPrompts.size > 0 ? 'attention' : session.working ? 'working' : 'idle'
    return {
      sessionId,
      workspaceId: record.worktreeId,
      agent: record.agent,
      status,
      latestPrompt: track.latestPrompt,
      ...(track.lastAssistantMessage ? { lastAssistantMessage: track.lastAssistantMessage } : {}),
      ...(!hasDefaultAgentSessionTabTitle(record) || record.titleSource === 'user'
        ? { conversationName: record.title }
        : {}),
      ...(record.titleSource === 'user' ? { conversationNameSource: 'user' as const } : {}),
      forkedFrom: null,
      updatedAt: track.updatedAt
    }
  }

  private publish(sessionId: string): void {
    const track = this.tracks.get(sessionId)
    const summary = this.summary(sessionId)
    if (!track || !summary) {
      return
    }
    const { updatedAt: _updatedAt, ...facts } = summary
    const published = JSON.stringify(facts)
    if (published === track.published) {
      return
    }
    track.published = published
    track.updatedAt = this.now()
    this.emit({ type: 'status', session: { ...summary, updatedAt: track.updatedAt } })
  }
}
