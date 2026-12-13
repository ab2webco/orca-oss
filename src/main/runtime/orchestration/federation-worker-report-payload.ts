import type { WorkerReportOutcome } from './types'
import { OrchestrationError } from './orchestration-error'

export function parseFederatedWorkerReportPayload(
  payload: string | null,
  pulledFor: { taskId: string; dispatchId: string }
): {
  taskId: string
  dispatchId: string
  outcome: WorkerReportOutcome
  filesModified: string[]
  reportPath: string | null
  envelope: unknown
} {
  let parsed: unknown
  try {
    parsed = payload ? JSON.parse(payload) : null
  } catch {
    parsed = null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new OrchestrationError('invalid_argument', 'Federated worker report is invalid.')
  }
  // Why (ORCA-1704): an older member host relays the ids only when the member typed them, and the
  // Dispatch this report was pulled for already names them; a typed id that differs still refuses.
  const report: Record<string, unknown> = {
    taskId: pulledFor.taskId,
    dispatchId: pulledFor.dispatchId,
    ...(parsed as Record<string, unknown>)
  }
  if (
    typeof report.taskId !== 'string' ||
    typeof report.dispatchId !== 'string' ||
    (report.outcome !== 'succeeded' && report.outcome !== 'failed')
  ) {
    throw new OrchestrationError('invalid_argument', 'Federated worker report is incomplete.')
  }
  return {
    taskId: report.taskId,
    dispatchId: report.dispatchId,
    outcome: report.outcome,
    filesModified: Array.isArray(report.filesModified)
      ? report.filesModified.filter((file): file is string => typeof file === 'string')
      : [],
    reportPath: typeof report.reportPath === 'string' ? report.reportPath : null,
    envelope: report.envelope
  }
}
