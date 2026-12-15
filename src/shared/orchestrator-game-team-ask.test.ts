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

  // Why: a member asking politely often drops the "?"; that ask must still reach Pending.
  it('keeps a politely worded question that has no question mark', () => {
    for (const body of [
      'Thanks! Please confirm whether I should rebase onto main or merge it.',
      'Ok. Let me know which port the proxy should use.',
      'Sure, could you share the staging token so I can finish',
      'Perfect, tell me if you want the Windows job fixed in this PR too.',
      'Gracias. Por favor confirma si hago rebase o merge.',
      'Listo, avísame cuál rama uso para el hotfix.'
    ]) {
      expect(gameTeamMailAsks({ kind: 'escalation', subject: 'Daily', body })).toBe(true)
    }
    expect(isGameTeamAcknowledgement('Thanks, confirmed: the fix landed.')).toBe(true)
  })

  // Why: an offer of help copied to another member draws the same offer back, forever.
  it('treats an offer of help after a thank-you as an acknowledgement', () => {
    expect(
      isGameTeamAcknowledgement('Thanks @Nibbles, let me know if you need anything else.')
    ).toBe(true)
    expect(isGameTeamAcknowledgement('Gracias, avísame si necesitas algo más.')).toBe(true)
    expect(isGameTeamAcknowledgement('Thanks, let me know if the port works for you')).toBe(false)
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
