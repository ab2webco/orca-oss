import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import {
  gameReviewUrlKeyOf,
  sameGameReviewHead,
  withGameReviewRecord,
  type GameReviewRecord,
  type GameReviewReport,
  type GameTriagedReviewer
} from '../../shared/orchestrator-game-review-gate'
import {
  gameTriageMissingOf,
  type GameTriageFinding
} from '../../shared/orchestrator-game-review-triage'
import { WorkerReviewSchema } from './orchestration/worker-done-envelope'

const isRecord = (value: unknown): value is GameReviewRecord => {
  const one = value as Partial<GameReviewRecord> | null
  return (
    typeof one?.url === 'string' &&
    typeof one.headSha === 'string' &&
    typeof one.dispatchId === 'string' &&
    typeof one.startedAt === 'string'
  )
}

/** The review a settled task's worker_done carried, as the runtime stored it in the task result. */
export function gameReviewReportOfResult(result: string | null): GameReviewReport | null {
  try {
    const parsed = WorkerReviewSchema.safeParse(
      (JSON.parse(result ?? 'null') as { envelope?: { review?: unknown } } | null)?.envelope?.review
    )
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** The records without a reviewer whose dispatch ended with no verdict, which would read as running for good. */
export function withoutEndedReviewers(
  records: readonly GameReviewRecord[],
  isLive: (dispatchId: string) => boolean
): GameReviewRecord[] {
  return records.filter((one) => one.verdict !== undefined || isLive(one.dispatchId))
}

/** Every reviewer dispatch on a PR head and its verdict, one file for this Orca, keyed by PR URL (ORCA-1515). */
export class GameReviewRecords {
  private records: Promise<GameReviewRecord[]> | null = null
  private readonly seenTasks = new Set<string>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dirOf: () => string,
    private readonly now: () => string = () => new Date().toISOString()
  ) {}

  read(): Promise<GameReviewRecord[]> {
    this.records ??= readFile(this.fileOf(), 'utf8')
      .then((text) => {
        const parsed: unknown = JSON.parse(text)
        return Array.isArray(parsed) ? parsed.filter(isRecord) : []
      })
      .catch(() => [])
    return this.records
  }

  /** A reviewer dispatched on a PR head; it reads as running until its verdict comes. */
  start(review: {
    url: string
    headSha: string
    dispatchId: string
    reviewer?: GameTriagedReviewer
  }): Promise<GameReviewRecord[]> {
    return this.change((records) =>
      withGameReviewRecord(records, { ...review, startedAt: this.now() })
    )
  }

  /** The verdicts of settled reviewer dispatches, kept once each. */
  report(
    reports: readonly { dispatchId: string; review: GameReviewReport }[]
  ): Promise<GameReviewRecord[]> {
    return this.change((records) =>
      reports.reduce((all, { dispatchId, review }) => {
        const key = gameReviewUrlKeyOf(review.url)
        const started = all.find(
          (one) => one.dispatchId === dispatchId && gameReviewUrlKeyOf(one.url) === key
        )
        if (started?.verdict !== undefined) {
          return all
        }
        const { verdict, counts } = review
        const at = this.now()
        return withGameReviewRecord(all, {
          url: review.url,
          headSha: review.headSha,
          dispatchId,
          ...(started?.reviewer ? { reviewer: started.reviewer } : {}),
          startedAt: started?.startedAt ?? at,
          verdict,
          counts,
          reportedAt: at
        })
      }, records)
    )
  }

  /**
   * The lead's triage of the newest triaged verdict at this PR head (ORCA-1600); refuses a head with
   * no such verdict and a triage that leaves a numbered finding out.
   */
  async triage(args: {
    url: string
    headSha: string
    findings: GameTriageFinding[]
  }): Promise<GameReviewRecord> {
    const triaged: { record?: GameReviewRecord } = {}
    await this.change((records) => {
      const key = gameReviewUrlKeyOf(args.url)
      const verdict = records.findLast(
        (one) =>
          one.reviewer !== undefined &&
          one.verdict !== undefined &&
          gameReviewUrlKeyOf(one.url) === key &&
          sameGameReviewHead(one.headSha, args.headSha)
      )
      if (!verdict) {
        throw new Error(
          `No Codex or single-provider verdict on ${args.url} at ${args.headSha} to triage yet`
        )
      }
      const missing = gameTriageMissingOf(args.findings, verdict.counts)
      if (missing.length > 0) {
        throw new Error(`Triage every finding: ${missing.join(', ')} has no decision`)
      }
      triaged.record = { ...verdict, triage: { at: this.now(), findings: args.findings } }
      return withGameReviewRecord(records, triaged.record)
    })
    return triaged.record as GameReviewRecord
  }

  /** The verdicts settled tasks carried; each task's result is read once per run of Orca. */
  reportTasks(
    tasks: readonly { id: string; result: string | null }[],
    dispatchOf: (taskId: string) => string | null
  ): Promise<GameReviewRecord[]> {
    const fresh = tasks.filter((task) => !this.seenTasks.has(task.id))
    fresh.forEach((task) => this.seenTasks.add(task.id))
    const reports = fresh.flatMap((task) => {
      const review = gameReviewReportOfResult(task.result)
      const dispatchId = review ? dispatchOf(task.id) : null
      return review && dispatchId ? [{ dispatchId, review }] : []
    })
    if (reports.length === 0) {
      return this.read()
    }
    // Why: a verdict whose write failed is read again next time, not lost until Orca restarts.
    return this.report(reports).catch((error: unknown) => {
      fresh.forEach((task) => this.seenTasks.delete(task.id))
      throw error
    })
  }

  private change(
    next: (records: GameReviewRecord[]) => GameReviewRecord[]
  ): Promise<GameReviewRecord[]> {
    const done = this.queue.then(async () => {
      const current = await this.read()
      const changed = next(current)
      if (changed === current) {
        return current
      }
      await mkdir(this.dirOf(), { recursive: true })
      const file = this.fileOf()
      // Why durable: a clean verdict must hold through a restart, or the lead reviews the PR again.
      await writeFileDurable(durableWriteTempPath(file), file, JSON.stringify(changed))
      this.records = Promise.resolve(changed)
      return changed
    })
    this.queue = done.catch(() => undefined)
    return done
  }

  private fileOf(): string {
    return join(this.dirOf(), 'records.json')
  }
}
