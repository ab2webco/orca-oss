import { describe, expect, it } from 'vitest'
import {
  gameTeamAskOptionsOf,
  gameTeamMailAsks,
  isGameTeamAcknowledgement
} from './orchestrator-game-team-ask'

describe('gameTeamMailAsks (ORCA-1754)', () => {
  it("drops a member's plain acknowledgement, the owner's capture", () => {
    expect(
      gameTeamMailAsks({
        kind: 'escalation',
        subject: 'Re: Daily',
        body: 'no, thanks, I only wait for CI'
      })
    ).toBe(false)
    expect(isGameTeamAcknowledgement('Gracias, entendido.')).toBe(true)
    expect(isGameTeamAcknowledgement('Thanks @Bramble, got it!')).toBe(true)
  })

  it('keeps every decision, blocking question or offered options, whatever the words', () => {
    expect(gameTeamMailAsks({ kind: 'decision_gate', subject: 'Ship', body: 'ok' })).toBe(true)
    expect(gameTeamMailAsks({ kind: 'question', subject: 'q', body: 'thanks' })).toBe(true)
    expect(
      gameTeamMailAsks({ kind: 'escalation', subject: 'x', body: 'ok', options: ['a', 'b'] })
    ).toBe(true)
  })

  // Why: a hidden real question is worse than one extra row, so unsure stays pending.
  it('keeps an escalation that is not clearly an acknowledgement', () => {
    for (const body of [
      'No CI runner is free, I cannot push',
      'Ok, but which port should I use?',
      'Thanks, but I am blocked on the release tag',
      'CI is red on the Windows job, run 123.'
    ]) {
      expect(gameTeamMailAsks({ kind: 'escalation', subject: 'Blocked', body })).toBe(true)
    }
  })

  it('treats a worker_done resent as an escalation report as no question', () => {
    expect(
      gameTeamMailAsks({ kind: 'escalation', subject: 'report', body: 'PR #1 is green' })
    ).toBe(false)
  })
})

describe('gameTeamAskOptionsOf (ORCA-1754)', () => {
  it('marks the recommended option and drops the mark from its label', () => {
    expect(gameTeamAskOptionsOf(['Ship now (Recommended)', 'Wait', ' [recomendado] ', ''])).toEqual(
      [
        { label: 'Ship now', recommended: true },
        { label: 'Wait', recommended: false }
      ]
    )
    expect(gameTeamAskOptionsOf(undefined)).toEqual([])
  })
})
