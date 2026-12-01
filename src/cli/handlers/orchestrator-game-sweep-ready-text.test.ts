import { describe, expect, it } from 'vitest'
import type { GameFleetRow } from '../../shared/orchestrator-game-fleet-verbs'
import { formatSweep } from './orchestrator-game-fleet-format'

const row = (ticket: string) => ({ ticket, name: ticket }) as GameFleetRow

describe('game sweep merge lines (ORCA-1517)', () => {
  it('prints ready, waits for the person and open findings after the finished members', () => {
    const text = formatSweep({
      closed: false,
      finished: [],
      ready: [
        { row: row('ORCA-1'), ready: { verdict: 'ready', why: 'PR #1 ready to merge' } },
        { row: row('ORCA-2'), ready: { verdict: 'owner', why: 'PR #2 waits for the person' } },
        {
          row: row('ORCA-3'),
          ready: { verdict: 'blocked', blockedBy: 'findings', why: 'findings open on PR #3' }
        }
      ]
    })
    expect(text.split('\n')).toEqual([
      'No finished members.',
      'ORCA-1 ready',
      '  why: PR #1 ready to merge',
      'ORCA-2 waits for the person',
      '  why: PR #2 waits for the person',
      'ORCA-3 blocked: findings open',
      '  why: findings open on PR #3'
    ])
  })

  it('reads as before when no PR is ready', () => {
    expect(formatSweep({ closed: false, finished: [] })).toBe('No finished members.')
  })
})
