import { describe, expect, it } from 'vitest'
import { usageUnknownReason } from './usage-unknown-reason'

const WINDOW = { usedPercent: 40, windowMinutes: 300, resetsAt: null, resetDescription: null }

function usage(error: string | null, windows = false) {
  return {
    session: windows ? WINDOW : null,
    weekly: windows ? WINDOW : null,
    error,
    status: (error ? 'error' : 'ok') as 'error' | 'ok'
  }
}

// ORCA-1593: every bar on a token host was a bare dash with no reason.
describe('usageUnknownReason', () => {
  it.each([
    ['No credentials', 'Usage unknown: no stored sign-in to read it.'],
    ['Rate limited by the token endpoint', 'Usage unknown: rate limited, retrying later.'],
    [
      'Claude usage refresh is waiting for the live Claude terminal to rotate its credentials.',
      'Usage unknown: waiting for a live terminal to renew the sign-in.'
    ],
    [
      'Claude plan usage is unavailable for this Claude CLI session.',
      'Usage unknown: the host could not read it.'
    ]
  ])('names the reason for %s without the raw host text', (error, reason) => {
    expect(usageUnknownReason(usage(error))).toBe(reason)
  })

  // System default on a host with no shared login has no token, so it must not blame one.
  it('blames the token only on a token row when there is no stored sign-in', () => {
    expect(usageUnknownReason(usage('No credentials'), false, true)).toBe(
      'Usage unknown: no stored sign-in to read it, and a token cannot read usage.'
    )
    expect(usageUnknownReason(usage('No credentials'))).not.toMatch(/token/)
  })

  it('says nothing when both windows have a figure or a read is in flight', () => {
    expect(usageUnknownReason(usage(null, true))).toBeNull()
    expect(usageUnknownReason({ ...usage('No credentials'), status: 'fetching' })).toBeNull()
    expect(usageUnknownReason(usage('No credentials'), true)).toBeNull()
    expect(usageUnknownReason(null)).toBeNull()
  })
})
