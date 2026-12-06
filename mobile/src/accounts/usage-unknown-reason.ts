import type { ProviderRateLimits } from '../components/accounts-snapshot'

// Why fixed host texts: the host sends English error strings, and these are the ones the
// owner's hosts report (ORCA-1593). Anything else gets the generic line, never the raw text.
const NO_STORED_LOGIN = 'No credentials'
const THROTTLED_PREFIX = 'Rate limited'
const WAITING_FOR_LIVE_TERMINAL = 'waiting for the live Claude terminal'

/** Why a usage window shows no figure, or null when there is nothing to explain. */
export function usageUnknownReason(
  usage: Pick<ProviderRateLimits, 'session' | 'weekly' | 'error' | 'status'> | null,
  isFetching = false,
  onToken = false
): string | null {
  if (!usage || isFetching || usage.status === 'fetching' || usage.status === 'idle') {
    return null
  }
  if (usage.session != null && usage.weekly != null) {
    return null
  }
  const error = usage.error ?? ''
  if (error === NO_STORED_LOGIN) {
    // Why the token clause only on a token row: System default and plain accounts have no token.
    return onToken
      ? 'Usage unknown: no stored sign-in to read it, and a token cannot read usage.'
      : 'Usage unknown: no stored sign-in to read it.'
  }
  if (error.startsWith(THROTTLED_PREFIX)) {
    return 'Usage unknown: rate limited, retrying later.'
  }
  if (error.includes(WAITING_FOR_LIVE_TERMINAL)) {
    return 'Usage unknown: waiting for a live terminal to renew the sign-in.'
  }
  return 'Usage unknown: the host could not read it.'
}
