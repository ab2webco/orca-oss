import { isProcessRunning } from './runtime-process-liveness'
import { RuntimeClientError } from './types'

export const RUNTIME_BUSY_CODE = 'runtime_busy'

/** Waits before each retry of a read the runtime turned away: 3 attempts, about 2 s in all. */
export const RUNTIME_BUSY_RETRY_DELAYS_MS: readonly number[] = [500, 1500]

const BUSY_REMOTE_CODES: ReadonlySet<string> = new Set(['remote_runtime_busy', RUNTIME_BUSY_CODE])

/**
 * A local connection the runtime refused or dropped unanswered, while the process that wrote the
 * runtime metadata is alive, is a busy runtime: past its connection cap Node closes new clients
 * without a word (ORCA-830), and the CLI used to call that "Orca Lab is not running" (ORCA-1338).
 */
export function classifyLocalRuntimeFailure(
  error: unknown,
  pid: number | null | undefined,
  isAlive: (pid: number | null | undefined) => boolean = isProcessRunning
): unknown {
  if (!(error instanceof RuntimeClientError) || error.code !== 'runtime_unavailable') {
    return error
  }
  if (!isAlive(pid)) {
    return error
  }
  const data = error.data && typeof error.data === 'object' ? error.data : {}
  return new RuntimeClientError(
    RUNTIME_BUSY_CODE,
    // Why not "is running": a live pid proves the process that published the runtime is alive, no more.
    `The Orca Lab process that published this runtime (pid ${pid}) is alive, but its runtime did not take this request: it is busy, or its connection slots are full.`,
    {
      ...data,
      pid,
      // Why in data: the transport's own words ("Restart Orca Lab") are wrong advice for a busy runtime.
      cause: error.message,
      nextSteps: ["Retry in a few seconds; 'orca status --json' shows whether it answers."]
    }
  )
}

export function isRuntimeBusyError(error: unknown): boolean {
  return error instanceof RuntimeClientError && BUSY_REMOTE_CODES.has(error.code)
}

/** Runs a read again while the runtime turns it away as busy; any other failure ends it at once. */
export async function retryWhileRuntimeBusy<T>(
  attempt: () => Promise<T>,
  wait: (ms: number) => Promise<void>,
  delaysMs: readonly number[] = RUNTIME_BUSY_RETRY_DELAYS_MS
): Promise<T> {
  for (let index = 0; ; index += 1) {
    try {
      return await attempt()
    } catch (error) {
      if (!isRuntimeBusyError(error) || index >= delaysMs.length) {
        throw error
      }
      await wait(delaysMs[index])
    }
  }
}
