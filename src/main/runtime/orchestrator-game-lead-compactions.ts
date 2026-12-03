import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import type { ClaudeCompaction } from '../agent-hooks/claude-compaction-tap'
import type { GameLeadCompactions } from '../../shared/orchestrator-game-lead-compactions'

type Entry = GameLeadCompactions & { paneKey: string }

// Why a cap: every Claude pane is counted, since a pane can become the lead after it compacted.
const ENTRIES_MAX = 100

const isEntry = (value: unknown): value is Entry => {
  const one = value as Partial<Entry> | null
  return (
    typeof one?.paneKey === 'string' &&
    typeof one.sessionId === 'string' &&
    typeof one.lastAt === 'string' &&
    Number.isInteger(one.count) &&
    (one.count ?? 0) > 0
  )
}

/** Each Claude conversation's compactions on this host, kept under user data across a restart (ORCA-1338). */
export class GameLeadCompactionLog {
  private entries: Entry[] | null = null
  private writes: Promise<void> = Promise.resolve()

  constructor(private readonly deps: { filePath: string | null; now?: () => Date }) {}

  /** Resolves once the count is on disk; a failed write keeps it in memory for this run. */
  record(compaction: ClaudeCompaction): Promise<void> {
    const entries = this.loaded()
    const at = (this.deps.now?.() ?? new Date()).toISOString()
    const index = entries.findIndex(
      (one) => one.paneKey === compaction.paneKey && one.sessionId === compaction.sessionId
    )
    const count = index === -1 ? 1 : entries[index].count + 1
    if (index !== -1) {
      entries.splice(index, 1)
    }
    entries.push({ ...compaction, count, lastAt: at })
    entries.splice(0, Math.max(0, entries.length - ENTRIES_MAX))
    const filePath = this.deps.filePath
    if (!filePath) {
      return Promise.resolve()
    }
    const text = `${JSON.stringify(entries)}\n`
    // Why chained: a later snapshot must never be renamed under an earlier one.
    this.writes = this.writes
      .then(async () => {
        await mkdir(dirname(filePath), { recursive: true })
        await writeFileDurable(durableWriteTempPath(filePath), filePath, text)
      })
      .catch((error: unknown) => {
        console.warn('[orchestrator-game] lead compactions not saved', error)
      })
    return this.writes
  }

  /**
   * The pane's count for the conversation it runs now; null when this host counted none for it,
   * never 0. With no current conversation known, the pane's latest counted one.
   */
  of(paneKey: string, currentSessionId: string | null): GameLeadCompactions | null {
    const entry = this.loaded().findLast(
      (one) =>
        one.paneKey === paneKey && (currentSessionId === null || one.sessionId === currentSessionId)
    )
    return entry ? { sessionId: entry.sessionId, count: entry.count, lastAt: entry.lastAt } : null
  }

  private loaded(): Entry[] {
    if (this.entries) {
      return this.entries
    }
    let read: unknown = []
    try {
      read = this.deps.filePath ? JSON.parse(readFileSync(this.deps.filePath, 'utf8')) : []
    } catch {
      // Why: a missing or damaged file is no count, which reads as unknown.
    }
    this.entries = Array.isArray(read) ? read.filter(isEntry) : []
    return this.entries
  }
}
