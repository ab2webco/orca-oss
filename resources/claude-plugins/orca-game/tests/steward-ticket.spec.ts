import { describe, expect, it } from 'vitest'

import { stewardBriefTicketOf, stewardTrackerTicketOf } from '../hooks/steward-ticket'

describe('stewardBriefTicketOf (ORCA-1602)', () => {
  it("reads the ticket and its whole title from a dispatch brief's TASK block", () => {
    const brief = [
      'You are a dispatched worker.',
      'Report with worker_done.',
      '=== TASK ===',
      'Work on ORCA-1602: Steward judge sees only the ticket id: give it the title',
      'https://plane.example/browse/ORCA-1602/',
      '',
      'Playbook: read docs/reference/playbooks/feature.md'
    ].join('\n')
    expect(stewardBriefTicketOf(brief)).toEqual({
      ticket: 'ORCA-1602',
      title: 'Steward judge sees only the ticket id: give it the title'
    })
  })

  it('a prompt that is no brief, or a TASK block naming no ticket, names nothing', () => {
    expect(stewardBriefTicketOf('Work on ORCA-7: Fix it')).toBeNull()
    expect(stewardBriefTicketOf('=== TASK ===\nReview the open PRs')).toBeNull()
    expect(stewardBriefTicketOf('=== TASK ===\nWork on ORCA-7')).toBeNull()
  })
})

describe('stewardTrackerTicketOf', () => {
  it("reads Plane's workItem and Linear's issue", () => {
    const plane = { ok: true, result: { workItem: { title: ' Fix it ', description: 'Why.' } } }
    const linear = { ok: true, result: { issue: { title: 'Fix it', description: null } } }
    expect(stewardTrackerTicketOf(JSON.stringify(plane))).toEqual({
      title: 'Fix it',
      description: 'Why.'
    })
    expect(stewardTrackerTicketOf(JSON.stringify(linear))).toEqual({
      title: 'Fix it',
      description: ''
    })
  })

  it('an error, an untitled item or no JSON is no ticket text', () => {
    expect(stewardTrackerTicketOf('{"ok":false,"error":{"code":"not_found"}}')).toBeNull()
    expect(stewardTrackerTicketOf('{"ok":true,"result":{"workItem":{"title":""}}}')).toBeNull()
    expect(stewardTrackerTicketOf('not json')).toBeNull()
  })

  it('bounds a long description', () => {
    const plane = { result: { workItem: { title: 't', description: 'd'.repeat(9000) } } }
    expect(stewardTrackerTicketOf(JSON.stringify(plane))?.description).toHaveLength(1500)
  })
})
