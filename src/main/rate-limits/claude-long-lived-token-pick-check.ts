import type { ClaudeLongLivedTokenCheck } from '../../shared/claude-account-auth-verdict'

// Why an hour: a verified one-year token rarely changes, and a revoked one shows within one pick cycle.
const VERIFIED_RECHECK_MS = 60 * 60_000
// Why a minute: an undecided or rejected check retries on the next launch, not on every launch in a burst.
const UNSETTLED_RECHECK_MS = 60_000

/** Whether a member pick should check this account's long-lived token again (ORCA-1506). */
export function isClaudeTokenCheckDue(
  previous: ClaudeLongLivedTokenCheck | undefined,
  now: number
): boolean {
  if (!previous) {
    return true
  }
  const age = now - previous.checkedAt
  return age >= (previous.state === 'verified' ? VERIFIED_RECHECK_MS : UNSETTLED_RECHECK_MS)
}
