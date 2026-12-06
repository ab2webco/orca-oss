import { RuntimeClientError } from './runtime/types'

// Why: these codes mean the runtime may have taken the create and finished it after the CLI gave up.
const UNKNOWN_OUTCOME_CODES: ReadonlySet<string> = new Set([
  'runtime_unavailable',
  'remote_runtime_unavailable',
  'runtime_busy',
  'remote_runtime_busy',
  'runtime_timeout',
  'runtime_request_cut',
  'invalid_runtime_response'
])

const CHECK_BEFORE_RETRY =
  "Check with 'orca plane list --filter everything --project <id>' whether the work item exists before you run 'orca plane create' again; a blind retry can create a duplicate."

/** A create that failed after its request left the CLI may still have written the work item (ORCA-1016). */
export function planeCreateUnknownOutcomeError(error: unknown): unknown {
  if (!(error instanceof RuntimeClientError) || !UNKNOWN_OUTCOME_CODES.has(error.code)) {
    return error
  }
  const data = error.data !== null && typeof error.data === 'object' ? error.data : {}
  if ((data as { requestSent?: unknown }).requestSent === false) {
    return error
  }
  return new RuntimeClientError(
    error.code,
    `plane create did not get an answer (${error.code}), but the work item may already exist in Plane.`,
    // Why replace nextSteps: "Retry in a few seconds" is the advice that duplicates tickets.
    { ...data, cause: error.message, nextSteps: [CHECK_BEFORE_RETRY] }
  )
}
