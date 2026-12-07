import { describe, expect, it } from 'vitest'
import { formatWorkerReportEvidence, workerReportEvidenceOf } from './worker-report-evidence'

describe('workerReportEvidenceOf', () => {
  it('recounts verified artifacts instead of trusting the stored count', () => {
    expect(
      workerReportEvidenceOf({
        messageId: 'msg_1',
        checkedAt: '2026-12-07T00:00:00.000Z',
        verified: 9,
        artifacts: [
          { kind: 'commit', ref: 'abc1234', verified: true, detail: 'on main' },
          { kind: 'file', ref: 'a.md', verified: false, detail: 'missing' }
        ]
      })
    ).toMatchObject({ messageId: 'msg_1', verified: 1 })
  })

  it('reads nothing before Orca checked the report', () => {
    expect(workerReportEvidenceOf(undefined)).toBeNull()
    expect(workerReportEvidenceOf({ messageId: 'msg_1' })).toBeNull()
  })
})

describe('formatWorkerReportEvidence', () => {
  it('says all verified when every artifact checked out', () => {
    expect(
      formatWorkerReportEvidence({
        messageId: 'msg_1',
        checkedAt: 'now',
        verified: 1,
        artifacts: [
          { kind: 'pr', ref: '#4', verified: true, detail: 'PR #4 at branch head abc1234' }
        ]
      })
    ).toBe('1/1 verified')
  })
})
