/** A paired host the game skipped: it did not answer within the deadline, now or a moment ago. */
export class GameHostUnansweredError extends Error {
  constructor(
    readonly environmentId: string,
    /** The deadline this read missed; null when the read was skipped for an earlier miss. */
    readonly deadlineMs: number | null = null
  ) {
    super(`Paired host ${environmentId} did not answer.`)
    this.name = 'GameHostUnansweredError'
  }
}

const isTimeout = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === 'runtime_timeout' ||
  (error instanceof Error && /timed out/i.test(error.message))

/** The read went to the host and got no answer in time; a skipped read never went (ORCA-1741). */
export const isGameHostMiss = (error: unknown): boolean =>
  error instanceof GameHostUnansweredError ? error.deadlineMs !== null : isTimeout(error)

const READ_ERROR_MAX = 160

/** What one failed read of a host says, on one line, for the lead's alert (ORCA-1741). */
export function gameHostReadErrorOf(error: unknown): string {
  if (error instanceof GameHostUnansweredError) {
    return error.deadlineMs === null
      ? 'skipped: the host gave no answer to a read a moment ago'
      : `no answer in ${Math.round(error.deadlineMs / 1_000)} s`
  }
  const code = (error as { code?: unknown } | null)?.code
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/\s+/g, ' ')
    .trim()
  const line = typeof code === 'string' && code !== message ? `${code}: ${message}` : message
  return line.length > READ_ERROR_MAX ? `${line.slice(0, READ_ERROR_MAX).trimEnd()}…` : line
}

/**
 * Bounds the game's reads of a paired host by wall time, queue wait included, and skips a host
 * that did not answer for a while. Why: a call's own timeout starts only once the host's call
 * queue runs it, so one silent host held every lead state read past the panel's deadline (ORCA-1199).
 */
export class GameHostAnswerGate {
  private readonly downUntil = new Map<string, number>()

  constructor(private readonly options: { downForMs: number; now?: () => number }) {}

  /** `marksSilence: false` when the miss alone proves no silence: a slow sweep, or one member's read. */
  async call<T>(
    environmentId: string,
    read: () => Promise<T>,
    deadlineMs: number,
    options: { marksSilence?: boolean } = {}
  ): Promise<T> {
    const until = this.downUntil.get(environmentId)
    if (until !== undefined) {
      if (this.now() < until) {
        throw new GameHostUnansweredError(environmentId)
      }
      this.downUntil.delete(environmentId)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new GameHostUnansweredError(environmentId, deadlineMs)),
        deadlineMs
      )
    })
    try {
      return await Promise.race([read(), deadline])
    } catch (error) {
      if (options.marksSilence !== false && isGameHostMiss(error)) {
        this.markSilent(environmentId)
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  /** Skips the host for the down window, once its caller proved it silent. */
  markSilent(environmentId: string): void {
    this.downUntil.set(environmentId, this.now() + this.options.downForMs)
  }

  private now(): number {
    return (this.options.now ?? Date.now)()
  }
}
