import { createHash } from 'node:crypto'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentJournalBoundedPayload,
  AgentJournalItemBody,
  AgentJournalMessageItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnScope } from '../../shared/agent-session/journal/agent-session-journal-turn-scope'

const PAYLOAD_HEAD_BYTES = 16_384

/** One row the projection wants written; the journal store assigns sequence and revision. */
export type ProjectedJournalRow = {
  itemId: string
  body: AgentJournalItemBody
  turnScope: AgentJournalTurnScope
}

export function boundedPayload(text: string): AgentJournalBoundedPayload {
  const bytes = Buffer.from(text, 'utf8')
  const truncated = bytes.byteLength > PAYLOAD_HEAD_BYTES
  return {
    head: truncated ? bytes.subarray(0, PAYLOAD_HEAD_BYTES).toString('utf8') : text,
    byteLength: bytes.byteLength,
    digest: createHash('sha256').update(bytes).digest('hex'),
    truncated
  }
}

type ContentBlock = { type: string; [key: string]: unknown }

function textOfToolResult(content: unknown): string {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return ''
  }
  return content
    .map((block: ContentBlock) =>
      block.type === 'text' && typeof block.text === 'string' ? block.text : ''
    )
    .filter(Boolean)
    .join('\n')
}

type OpenTurn = {
  itemId: string
  turnId: string
  startedAt: number
  userItemId?: string
  stopRequested?: boolean
}

/**
 * Projects a Claude Agent SDK stream onto upstream v1.4.304's journal rows. Item ids are stable per
 * API message content block and per tool call, so a partial stream event and the final assistant
 * message revise the same row instead of adding a second one.
 */
export class ClaudeSdkJournalProjector {
  private turn: OpenTurn | null = null
  private streaming = new Map<string, string>()
  private toolNames = new Map<string, { name: string; input: unknown }>()
  private turnCount = 0
  private streamKey: string | null = null
  /** Blocks already settled per API message: the CLI sends each content block as its own frame. */
  private settledBlocks = new Map<string, number>()

  constructor(private readonly now: () => number = Date.now) {}

  get openTurnItemId(): string | null {
    return this.turn?.itemId ?? null
  }

  /** The turn a row written now belongs to, or the thread between turns. */
  currentScope(): AgentJournalTurnScope {
    return this.turn ? { kind: 'turn', turnItemId: this.turn.itemId } : { kind: 'thread' }
  }

  /** The person's message as Orca sent it, and the turn it opens when none is running. */
  userSent(
    userItemId: string,
    blocks: AgentJournalMessageItem['blocks'],
    startedAt = this.now()
  ): ProjectedJournalRow[] {
    const rows: ProjectedJournalRow[] = []
    if (!this.turn) {
      this.turnCount += 1
      const turnId = `turn-${this.turnCount}`
      this.turn = { itemId: `turn:${userItemId}`, turnId, startedAt, userItemId }
      rows.push(this.turnRow('running'))
    }
    rows.push({
      itemId: userItemId,
      body: { kind: 'message', role: 'user', blocks },
      turnScope: this.currentScope()
    })
    return rows
  }

  private turnRow(
    state: 'running' | 'completed' | 'interrupted',
    end?: {
      outcome: 'success' | 'failure' | 'cancellation'
      durationMs?: number
      completedAt?: number
    }
  ): ProjectedJournalRow {
    const turn = this.turn as OpenTurn
    return {
      itemId: turn.itemId,
      body: {
        kind: 'turn',
        turnId: turn.turnId,
        state,
        startedAt: turn.startedAt,
        ...(turn.userItemId ? { userItemId: turn.userItemId } : {}),
        ...(end ? { outcome: end.outcome, completedAt: end.completedAt ?? this.now() } : {}),
        ...(end?.durationMs !== undefined ? { durationMs: end.durationMs } : {})
      },
      turnScope: { kind: 'turn', turnItemId: turn.itemId }
    }
  }

  /** The person pressed Stop: the CLI then reports the abort as an error, which is not a failure. */
  stopRequested(): void {
    if (this.turn) {
      this.turn.stopRequested = true
    }
  }

  /** Closes the open turn as stopped by the person, when the SDK's result never arrives. */
  interrupted(completedAt?: number): ProjectedJournalRow[] {
    if (!this.turn) {
      return []
    }
    const row = this.turnRow('interrupted', { outcome: 'cancellation', completedAt })
    this.endTurn()
    return [row]
  }

  /** Closes the open turn of a saved conversation being read back, which has no SDK result. */
  restoredTurnEnded(completedAt?: number): ProjectedJournalRow[] {
    if (!this.turn) {
      return []
    }
    const row = this.turnRow('completed', { outcome: 'success', completedAt })
    this.endTurn()
    return [row]
  }

  project(message: SDKMessage): ProjectedJournalRow[] {
    switch (message.type) {
      case 'stream_event':
        return this.projectStreamEvent(message.event as unknown as Record<string, unknown>)
      case 'assistant':
        return this.projectAssistant(
          message.message.id,
          message.message.content as unknown as ContentBlock[]
        )
      case 'user':
        return this.projectToolResults(message.message.content)
      case 'result':
        return this.projectResult(message)
      // Why no rows: these feed session state (init, catalogs, usage, suggestions), not the journal.
      case 'system':
      case 'auth_status':
      case 'conversation_reset':
      case 'prompt_suggestion':
      case 'rate_limit_event':
      case 'tool_progress':
      case 'tool_use_summary':
        return []
    }
  }

  private projectStreamEvent(event: Record<string, unknown>): ProjectedJournalRow[] {
    if (event.type === 'message_start') {
      const started = event.message as { id?: string } | undefined
      this.streamKey = started?.id ?? null
      return []
    }
    if (event.type !== 'content_block_delta' || !this.streamKey) {
      return []
    }
    const delta = event.delta as { type?: string; text?: string; thinking?: string } | undefined
    const piece =
      delta?.type === 'text_delta'
        ? delta.text
        : delta?.type === 'thinking_delta'
          ? delta.thinking
          : undefined
    if (typeof piece !== 'string') {
      return []
    }
    const itemId = `${this.streamKey}:${String(event.index)}`
    const text = (this.streaming.get(itemId) ?? '') + piece
    this.streaming.set(itemId, text)
    const role = delta?.type === 'thinking_delta' ? 'reasoning' : 'assistant'
    return [
      {
        itemId,
        body: {
          kind: 'message',
          role,
          blocks: [{ type: 'text', text }],
          ...(role === 'reasoning' ? { state: 'running' as const } : {})
        },
        turnScope: this.currentScope()
      }
    ]
  }

  projectAssistant(messageId: string, content: ContentBlock[]): ProjectedJournalRow[] {
    const rows: ProjectedJournalRow[] = []
    const settled = this.settledBlocks.get(messageId) ?? 0
    this.settledBlocks.set(messageId, settled + content.length)
    content.forEach((block, position) => {
      const itemId = `${messageId}:${settled + position}`
      this.streaming.delete(itemId)
      if (block.type === 'text' && typeof block.text === 'string') {
        rows.push({
          itemId,
          body: {
            kind: 'message',
            role: 'assistant',
            blocks: [{ type: 'text', text: block.text }]
          },
          turnScope: this.currentScope()
        })
      } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
        rows.push({
          itemId,
          body: {
            kind: 'message',
            role: 'reasoning',
            blocks: [{ type: 'text', text: block.thinking }],
            state: 'completed',
            completedAt: this.now()
          },
          turnScope: this.currentScope()
        })
      } else if (block.type === 'tool_use' && typeof block.id === 'string') {
        const name = typeof block.name === 'string' ? block.name : 'tool'
        this.toolNames.set(block.id, { name, input: block.input })
        rows.push({
          itemId: `tool:${block.id}`,
          body: { kind: 'tool-call', name, input: block.input, callId: block.id, state: 'running' },
          turnScope: this.currentScope()
        })
      }
    })
    return rows
  }

  projectToolResults(content: unknown): ProjectedJournalRow[] {
    if (!Array.isArray(content)) {
      return []
    }
    return (content as ContentBlock[]).flatMap((block) => {
      if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string') {
        return []
      }
      const call = this.toolNames.get(block.tool_use_id) ?? { name: 'tool', input: null }
      return [
        {
          itemId: `tool:${block.tool_use_id}`,
          body: {
            kind: 'tool-call' as const,
            name: call.name,
            input: call.input,
            callId: block.tool_use_id,
            state: block.is_error === true ? ('failed' as const) : ('completed' as const),
            output: boundedPayload(textOfToolResult(block.content))
          },
          turnScope: this.currentScope()
        }
      ]
    })
  }

  private projectResult(message: Extract<SDKMessage, { type: 'result' }>): ProjectedJournalRow[] {
    if (!this.turn) {
      return []
    }
    const succeeded = message.subtype === 'success' && !message.is_error
    const row =
      !succeeded && this.turn.stopRequested
        ? this.turnRow('interrupted', { outcome: 'cancellation', durationMs: message.duration_ms })
        : this.turnRow('completed', {
            outcome: succeeded ? 'success' : 'failure',
            durationMs: message.duration_ms
          })
    this.endTurn()
    return [row]
  }

  private endTurn(): void {
    this.turn = null
    this.settledBlocks.clear()
  }
}
