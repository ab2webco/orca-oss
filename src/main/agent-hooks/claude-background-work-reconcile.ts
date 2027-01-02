import { execFile } from 'node:child_process'
import { open, readdir, readlink, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { claudeFinishedTaskIdsOfPrompt } from '../../shared/claude-background-task-inventory'

/** What a Claude session's transcript records of its background tasks. */
export type ClaudeTranscriptTaskLedger = {
  /** Task id -> the file its shell writes to while it runs. */
  outputPathById: Map<string, string>
  /** Tasks the transcript records as ended: a task-notification end status or a TaskStop result. */
  endedIds: Set<string>
}

export const emptyClaudeTranscriptTaskLedger = (): ClaudeTranscriptTaskLedger => ({
  outputPathById: new Map(),
  endedIds: new Set()
})

const objectOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null

const toolUseResultOf = (line: string): Record<string, unknown> | null => {
  try {
    return objectOf(objectOf(JSON.parse(line))?.toolUseResult)
  } catch {
    return null
  }
}

/**
 * Fold one transcript line into the ledger. Why the transcript: a task stopped from Claude's
 * task manager while the turn is over fires no hook; only this `killed` notice records it (ORCA-1839).
 */
export function foldClaudeTranscriptTaskLine(
  ledger: ClaudeTranscriptTaskLedger,
  line: string
): void {
  if (line.includes('<task-notification>')) {
    for (const id of claudeFinishedTaskIdsOfPrompt(line)) {
      ledger.endedIds.add(id)
    }
  }
  if (line.includes('"backgroundTaskId"')) {
    const result = toolUseResultOf(line)
    const id = result?.backgroundTaskId
    const outputPath = result?.backgroundOutputPath
    if (typeof id === 'string' && typeof outputPath === 'string' && outputPath.length > 0) {
      ledger.outputPathById.set(id, outputPath)
    }
  }
  if (line.includes('"task_type"') && line.includes('Successfully stopped task')) {
    const result = toolUseResultOf(line)
    if (typeof result?.task_id === 'string' && typeof result.task_type === 'string') {
      ledger.endedIds.add(result.task_id)
    }
  }
}

const READ_CHUNK_BYTES = 1024 * 1024

type LedgerCursor = {
  offset: number
  partial: string
  // Why: a 1 MB chunk can end inside a multi-byte character; the decoder carries its bytes over.
  decoder: StringDecoder
  ledger: ClaudeTranscriptTaskLedger
}

/** Reads each transcript once, then only the bytes appended since the last read. */
export class ClaudeTranscriptTaskLedgers {
  private readonly cursors = new Map<string, LedgerCursor>()

  async read(transcriptPath: string): Promise<ClaudeTranscriptTaskLedger | null> {
    let size: number
    try {
      size = (await stat(transcriptPath)).size
    } catch {
      this.cursors.delete(transcriptPath)
      return null
    }
    let cursor = this.cursors.get(transcriptPath)
    if (!cursor || size < cursor.offset) {
      cursor = {
        offset: 0,
        partial: '',
        decoder: new StringDecoder('utf8'),
        ledger: emptyClaudeTranscriptTaskLedger()
      }
      this.cursors.set(transcriptPath, cursor)
    }
    if (size === cursor.offset) {
      return cursor.ledger
    }
    try {
      const handle = await open(transcriptPath, 'r')
      try {
        const buffer = Buffer.alloc(READ_CHUNK_BYTES)
        while (cursor.offset < size) {
          const { bytesRead } = await handle.read(buffer, 0, READ_CHUNK_BYTES, cursor.offset)
          if (bytesRead === 0) {
            break
          }
          cursor.offset += bytesRead
          const lines = (
            cursor.partial + cursor.decoder.write(buffer.subarray(0, bytesRead))
          ).split('\n')
          cursor.partial = lines.pop() ?? ''
          for (const line of lines) {
            foldClaudeTranscriptTaskLine(cursor.ledger, line)
          }
        }
      } finally {
        await handle.close()
      }
    } catch {
      this.cursors.delete(transcriptPath)
      return null
    }
    return cursor.ledger
  }

  /** Drop cursors for transcripts no pane waits on any more. */
  retain(transcriptPaths: ReadonlySet<string>): void {
    for (const path of this.cursors.keys()) {
      if (!transcriptPaths.has(path)) {
        this.cursors.delete(path)
      }
    }
  }
}

/** Whether a process still holds a task's output file open; null when this host cannot tell. */
export type ClaudeTaskShellLiveness = (outputPath: string) => Promise<boolean | null>

function lsofHoldsFile(path: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    execFile('lsof', ['-w', '-t', '--', path], { timeout: 10_000 }, (error, stdout, stderr) => {
      if (/\d/.test(stdout)) {
        resolve(true)
        return
      }
      // Why: lsof exits 1 with no output both for "no holder" and nothing else once -w hides warnings.
      const exitCode = (error as { code?: unknown } | null)?.code
      resolve(exitCode === 1 && stdout.trim() === '' && stderr.trim() === '' ? false : null)
    })
  })
}

async function procHoldsFile(path: string): Promise<boolean | null> {
  let pids: string[]
  try {
    pids = (await readdir('/proc')).filter((entry) => /^\d+$/.test(entry))
  } catch {
    return null
  }
  for (const pid of pids) {
    let fds: string[]
    try {
      fds = await readdir(join('/proc', pid, 'fd'))
    } catch {
      continue
    }
    for (const fd of fds) {
      try {
        if ((await readlink(join('/proc', pid, 'fd', fd))) === path) {
          return true
        }
      } catch {
        // Why: a process can exit or close the fd between readdir and readlink.
      }
    }
  }
  return false
}

/** The host's own process table: lsof on macOS, /proc on Linux, unknown elsewhere (Windows). */
export async function claudeTaskShellLivenessOfHost(
  outputPath: string,
  platform: NodeJS.Platform = process.platform
): Promise<boolean | null> {
  let path: string
  try {
    path = await realpath(outputPath)
  } catch {
    return null
  }
  if (platform === 'darwin') {
    return lsofHoldsFile(path)
  }
  if (platform === 'linux') {
    return procHoldsFile(path)
  }
  return null
}

export type ClaudeBackgroundWork = 'ended' | 'running' | 'unknown'

/**
 * Whether the tasks Claude last listed as running still run. A task ends when the transcript
 * records its end or no process holds its output file; any task this cannot tell keeps it `unknown`.
 */
export async function claudeBackgroundWorkOf(
  runningTaskIds: ReadonlySet<string>,
  ledger: ClaudeTranscriptTaskLedger,
  isShellAlive: ClaudeTaskShellLiveness
): Promise<ClaudeBackgroundWork> {
  if (runningTaskIds.size === 0) {
    return 'unknown'
  }
  let unknown = false
  for (const id of runningTaskIds) {
    if (ledger.endedIds.has(id)) {
      continue
    }
    const outputPath = ledger.outputPathById.get(id)
    const alive = outputPath ? await isShellAlive(outputPath).catch(() => null) : null
    if (alive === true) {
      return 'running'
    }
    if (alive === null) {
      unknown = true
    }
  }
  return unknown ? 'unknown' : 'ended'
}

/** A Claude pane whose turn ended with only named background tasks holding it `working`. */
export type ClaudeBackgroundOnlyPane = {
  paneKey: string
  transcriptPath: string
  runningTaskIds: ReadonlySet<string>
  /** The status row the sweep read; the host ends the pane only while it is still that row. */
  observed: unknown
}

export type ClaudeBackgroundWorkSweepHost = {
  backgroundOnlyPanes: () => ClaudeBackgroundOnlyPane[]
  /** Transcripts of every pane still alive here; a cursor lives as long as its pane, not its wait. */
  livePaneTranscripts: () => ReadonlySet<string>
  endBackgroundWork: (pane: ClaudeBackgroundOnlyPane) => boolean
}

// Why a minute: nothing else reports these panes, and a stale `working` costs only that lag.
export const CLAUDE_BACKGROUND_WORK_SWEEP_MS = 60_000

/** Ends panes whose background tasks ended with no hook, on this host only (ORCA-1839). */
export class ClaudeBackgroundWorkSweep {
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight: Promise<number> | null = null
  private readonly ledgers = new ClaudeTranscriptTaskLedgers()

  constructor(
    private readonly host: ClaudeBackgroundWorkSweepHost,
    private readonly isShellAlive: ClaudeTaskShellLiveness = claudeTaskShellLivenessOfHost
  ) {}

  start(intervalMs = CLAUDE_BACKGROUND_WORK_SWEEP_MS): void {
    if (this.timer) {
      return
    }
    this.timer = setInterval(() => void this.sweep(), intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Returns how many panes it ended. */
  sweep(isShellAlive: ClaudeTaskShellLiveness = this.isShellAlive): Promise<number> {
    this.inFlight ??= this.sweepOnce(isShellAlive).finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async sweepOnce(isShellAlive: ClaudeTaskShellLiveness): Promise<number> {
    const panes = this.host.backgroundOnlyPanes()
    // Why not only the waiting panes: a pane's next turn dropped its cursor, and a 63 MB transcript was read again.
    this.ledgers.retain(this.host.livePaneTranscripts())
    let ended = 0
    for (const pane of panes) {
      try {
        const ledger = await this.ledgers.read(pane.transcriptPath)
        const work = ledger
          ? await claudeBackgroundWorkOf(pane.runningTaskIds, ledger, isShellAlive)
          : 'unknown'
        if (work === 'ended' && this.host.endBackgroundWork(pane)) {
          ended += 1
        }
      } catch (error) {
        console.warn('[agent-hooks] background work sweep failed', { paneKey: pane.paneKey, error })
      }
    }
    return ended
  }
}
