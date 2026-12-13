import { describe, expect, it } from 'vitest'
import { parseFederatedWorkerReportPayload } from './federation-worker-report-payload'

const PULLED_FOR = { taskId: 'task_home', dispatchId: 'ctx_home' }

describe('parseFederatedWorkerReportPayload', () => {
  it('takes the ids an older member host left out from the Dispatch it was pulled for (ORCA-1704)', () => {
    expect(
      parseFederatedWorkerReportPayload(JSON.stringify({ outcome: 'succeeded' }), PULLED_FOR)
    ).toMatchObject({ taskId: 'task_home', dispatchId: 'ctx_home', outcome: 'succeeded' })
  })

  it('keeps the ids the member typed, so a mismatch still refuses at the caller', () => {
    expect(
      parseFederatedWorkerReportPayload(
        JSON.stringify({ outcome: 'failed', taskId: 'task_other', dispatchId: 'ctx_other' }),
        PULLED_FOR
      )
    ).toMatchObject({ taskId: 'task_other', dispatchId: 'ctx_other' })
  })

  it('still refuses a report without an outcome', () => {
    expect(() => parseFederatedWorkerReportPayload(JSON.stringify({}), PULLED_FOR)).toThrow(
      'Federated worker report is incomplete.'
    )
  })
})
