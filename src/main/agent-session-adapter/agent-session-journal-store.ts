import { randomUUID } from 'node:crypto'
import type {
  AgentSessionHistoryDirection,
  AgentSessionHistoryPage,
  AgentSessionJournalBatch
} from '../../shared/agent-session/agent-session-wire'
import type { AgentJournalCursor } from '../../shared/agent-session/journal/agent-session-journal-identity'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'

type StoredItem = { item: AgentJournalRenderItem; lastWrite: number }

export type JournalPageRequest = {
  direction: AgentSessionHistoryDirection
  cursor?: AgentJournalCursor
  limit: number
}

/**
 * One chat's journal in memory. `sequence` on an item is the write that created it, so a revised
 * row keeps its place; the cursor counts every write, so an `after` read returns each row revised
 * since, as the current state rather than a delta.
 */
export class AgentSessionJournalStore {
  readonly epoch: string
  private head = 0
  private readonly items = new Map<string, StoredItem>()
  private readonly submissions = new Map<string, AgentJournalSubmission>()

  constructor(
    readonly sessionId: string,
    private readonly now: () => number = Date.now,
    epoch: string = randomUUID()
  ) {
    this.epoch = epoch
  }

  get cursor(): AgentJournalCursor {
    return { epoch: this.epoch, sequence: this.head }
  }

  write(rows: ProjectedJournalRow[]): AgentSessionJournalBatch | null {
    if (rows.length === 0) {
      return null
    }
    this.head += 1
    const written: AgentJournalRenderItem[] = []
    rows.forEach((row, index) => {
      const previous = this.items.get(row.itemId)?.item
      const sequenceIndex = previous ? previous.sequenceIndex : index > 0 ? index : undefined
      const item: AgentJournalRenderItem = {
        itemId: row.itemId,
        revision: (previous?.revision ?? 0) + 1,
        body: row.body,
        sequence: previous?.sequence ?? this.head,
        ...(sequenceIndex ? { sequenceIndex } : {}),
        observedAt: previous?.observedAt ?? this.now(),
        turnScope: row.turnScope
      }
      this.items.set(row.itemId, { item, lastWrite: this.head })
      written.push(item)
    })
    return { cursor: this.cursor, items: written, removedItemIds: [], submissions: [] }
  }

  /** Drops rows a provider retracted; a later read no longer lists them. */
  remove(itemIds: readonly string[]): AgentSessionJournalBatch | null {
    const removed = itemIds.filter((itemId) => this.items.delete(itemId))
    if (removed.length === 0) {
      return null
    }
    this.head += 1
    return { cursor: this.cursor, items: [], removedItemIds: removed, submissions: [] }
  }

  recordSubmission(submission: AgentJournalSubmission): AgentSessionJournalBatch {
    this.head += 1
    const stored = { ...submission, submittedSequence: submission.submittedSequence ?? this.head }
    this.submissions.set(submission.clientMessageId, stored)
    return { cursor: this.cursor, items: [], removedItemIds: [], submissions: [stored] }
  }

  item(itemId: string): AgentJournalRenderItem | undefined {
    return this.items.get(itemId)?.item
  }

  submission(clientMessageId: string): AgentJournalSubmission | undefined {
    return this.submissions.get(clientMessageId)
  }

  private ordered(): StoredItem[] {
    return [...this.items.values()].sort(
      (a, b) =>
        a.item.sequence - b.item.sequence ||
        (a.item.sequenceIndex ?? 0) - (b.item.sequenceIndex ?? 0)
    )
  }

  page(request: JournalPageRequest): AgentSessionHistoryPage {
    const all = this.ordered()
    const foreign = request.cursor !== undefined && request.cursor.epoch !== this.epoch
    let picked: StoredItem[]
    let hasOlder = false
    let hasNewer = false
    if (request.direction === 'after' && request.cursor && !foreign) {
      const since = all.filter((entry) => entry.lastWrite > request.cursor!.sequence)
      picked = since.slice(0, request.limit)
      hasNewer = since.length > picked.length
    } else if (request.direction === 'before' && request.cursor && !foreign) {
      const older = all.filter((entry) => entry.item.sequence < request.cursor!.sequence)
      picked = older.slice(Math.max(0, older.length - request.limit))
      hasOlder = older.length > picked.length
    } else {
      picked = all.slice(Math.max(0, all.length - request.limit))
      hasOlder = all.length > picked.length
    }
    const items = picked.map((entry) => entry.item)
    const oldest = items[0] ? { epoch: this.epoch, sequence: items[0].sequence } : null
    const newest = items.length > 0 ? this.cursor : null
    return {
      sessionId: this.sessionId,
      epoch: this.epoch,
      direction: request.direction,
      items,
      removedItemIds: [],
      submissions: [...this.submissions.values()],
      window: {
        oldest,
        newest,
        nextCursor:
          request.direction === 'before' ? (oldest ?? request.cursor ?? this.cursor) : this.cursor
      },
      liveCursor: this.cursor,
      hasOlder,
      hasNewer,
      hostNow: this.now()
    }
  }
}
