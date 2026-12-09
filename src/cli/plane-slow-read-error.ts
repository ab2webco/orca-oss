import { RuntimeClientError } from './runtime/types'

const NARROW_THE_READ =
  "Narrow it with --project <id> and --workspace <id> ('orca plane project list --json' gives both); 'orca status --json' shows whether Orca Lab answers."

/**
 * A timeout proves only that no answer came in time; a wide Plane list is one way
 * to get there (one request per project inside Plane's rate limit, ORCA-1619).
 */
export function planeSlowReadError(command: string, error: unknown): unknown {
  if (!(error instanceof RuntimeClientError) || error.code !== 'runtime_timeout') {
    return error
  }
  const data: { nextSteps?: unknown } =
    error.data !== null && typeof error.data === 'object' ? error.data : {}
  const nextSteps = Array.isArray(data.nextSteps) ? data.nextSteps : []
  // Why keep the message: withMainHangRecord appends what it learned about the main process to it.
  return new RuntimeClientError(
    error.code,
    `${command}: ${error.message} A list across every project reads each one within Plane's per-workspace rate limit and can take longer than that.`,
    { ...data, nextSteps: [...nextSteps, NARROW_THE_READ] }
  )
}
