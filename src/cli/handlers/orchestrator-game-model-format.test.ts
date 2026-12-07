import { describe, expect, it } from 'vitest'
import { formatFleet } from './orchestrator-game-fleet-format'
import { formatGameMember } from './orchestrator-game-member'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { DEFAULT_GAME_LEAD } from '../../shared/orchestrator-game-lead'
import { gameMemberReportOf } from '../../shared/orchestrator-game-member-report'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import { LEAD, member } from './orchestrator-game-fleet-test-fixtures'

const routed = member({
  launch: { model: 'Opus 5.5', effort: 'high', source: 'session' },
  advisor: {
    model: 'Opus 5.5',
    effort: 'high',
    pinned: { model: false, effort: false },
    routedModel: 'claude-opus-5-5',
    sessionModel: 'claude-sonnet-5-5',
    line: 'jev · model: Opus 5.5 · high effort · code floor (Jev: code)'
  }
}) as unknown as GameAgent

// ORCA-851: the lead reads which model serves each member without opening the Panel.
describe('the served model in game fleet and game member', () => {
  it('prints a MODEL column, and - for a member whose host sent none', () => {
    const plain = member({ paneKey: 'p2', displayName: 'CIN-2 Old host' })
    const lines = formatFleet(
      gameFleetReportOf({ lead: DEFAULT_GAME_LEAD, agents: [LEAD, routed, plain] as never })
    ).split('\n')
    expect(lines[1]).toContain('MODEL')
    expect(lines.find((line) => line.includes('CIN-1'))).toContain('Sonnet 5.5 → Opus 5.5 · high')
    expect(lines.find((line) => line.includes('CIN-2'))).toMatch(/claude\s+-\s+-\s/)
  })

  it('names the model and who chose it on the member line', () => {
    const text = formatGameMember(
      gameMemberReportOf({
        agent: routed,
        terminalLines: [],
        dispatches: [],
        current: null,
        messages: [],
        leadHandle: 'term_lead',
        commits: [],
        notes: []
      })
    )
    expect(text.split('\n')[1]).toBe('model: Sonnet 5.5 → Opus 5.5 · high (code floor (Jev: code))')
  })
})

// ORCA-1597: the lead's report line keeps unproven claims apart from what the member measured.
describe("a worker_done's claims in game member", () => {
  it('prints the measured count and each unverified claim with its label under the report', () => {
    const text = formatGameMember(
      gameMemberReportOf({
        agent: routed,
        terminalLines: [],
        dispatches: [],
        current: null,
        messages: [
          {
            from_handle: 'term_1',
            to_handle: 'term_lead',
            type: 'worker_done',
            subject: 'Done',
            body: 'Shipped the seats fix.',
            created_at: '2026-10-16 11:00:00',
            payload: JSON.stringify({
              outcome: 'succeeded',
              envelope: {
                verification: [
                  { claim: 'suite passes', evidence: 'npm test', level: 'unit' },
                  { claim: 'no other caller', evidence: '', level: 'none', basis: 'guess' }
                ]
              }
            })
          }
        ],
        leadHandle: 'term_lead',
        commits: [],
        notes: []
      })
    ).split('\n')
    const at = text.findIndex((line) => line.includes('worker_done: Shipped the seats fix.'))
    expect(text[at + 1]).toBe('    claims: 1 measured · unverified: no other caller (guess)')
  })
})

// ORCA-1601: the lead's report line says how many of a worker_done's artifacts Orca verified.
describe("a worker_done's checked artifacts in game member", () => {
  const evidence = {
    messageId: 'msg_done',
    checkedAt: '2026-12-07T00:00:00.000Z',
    verified: 1,
    artifacts: [
      { kind: 'pr' as const, ref: '#42', verified: true, detail: 'PR #42 at branch head abcdef1' },
      {
        kind: 'file' as const,
        ref: 'shot.png',
        verified: false,
        detail: 'blank (every pixel is one colour)'
      }
    ]
  }
  const reportWith = (id: string) =>
    formatGameMember(
      gameMemberReportOf({
        agent: {
          ...routed,
          reportClaims: { outcome: 'succeeded', measured: 1, unverified: [], evidence }
        },
        terminalLines: [],
        dispatches: [],
        current: null,
        messages: [
          {
            id,
            from_handle: 'term_1',
            to_handle: 'term_lead',
            type: 'worker_done',
            subject: 'Done',
            body: 'Shipped the seats fix.',
            created_at: '2026-10-16 11:00:00',
            payload: JSON.stringify({ outcome: 'succeeded', envelope: { verification: [] } })
          }
        ],
        leadHandle: 'term_lead',
        commits: [],
        notes: []
      })
    ).split('\n')

  it('prints the verified count and each unverified artifact under the report it checked', () => {
    const text = reportWith('msg_done')
    const at = text.findIndex((line) => line.includes('worker_done: Shipped the seats fix.'))
    expect(text[at + 2]).toBe(
      '    artifacts: 1/2 verified · unverified: file shot.png (blank (every pixel is one colour))'
    )
  })

  it('prints nothing under an earlier report the check was not for', () => {
    expect(reportWith('msg_earlier').some((line) => line.includes('artifacts:'))).toBe(false)
  })
})
