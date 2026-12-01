import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import {
  gameReviewUrlKeyOf,
  withGameReviewRecord,
  type GameReviewRecord,
  type GameReviewReport
} from '../../shared/orchestrator-game-review-gate'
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
  start(review: { url: string; headSha: string; dispatchId: string }): Promise<GameReviewRecord[]> {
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
          startedAt: started?.startedAt ?? at,
          verdict,
          counts,
          reportedAt: at
        })
      }, records)
    )
  }

  /** The verdicts settled tasks carried; each task's result is read once per run of Orca. */
  reportTasks(
    tasks: readonly { id: string; result: string | null }[],
    dispatchOf: (taskId: string) => string | null
  ): Promise<GameReviewRecord[]> {
    const reports = tasks.flatMap((task) => {
      if (this.seenTasks.has(task.id)) {
        return []
      }
      this.seenTasks.add(task.id)
      const review = gameReviewReportOfResult(task.result)
      const dispatchId = review ? dispatchOf(task.id) : null
      return review && dispatchId ? [{ dispatchId, review }] : []
    })
    return reports.length > 0 ? this.report(reports) : this.read()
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
