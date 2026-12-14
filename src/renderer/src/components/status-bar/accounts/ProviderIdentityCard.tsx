// ORCA-1718 stand-in: the account usage card is the /usage panel of a Codex chat, which our build
// does not open; a Claude chat's usage reaches it only once the backend reports account usage.
import type React from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'

export function ProviderIdentityCard(_props: {
  p: ProviderRateLimits
  accountLabel?: string
  statusContent?: React.ReactNode
  footer?: React.ReactNode
  usageSignInHint?: string
  usagePercentageDisplay: UsagePercentageDisplay
  onRefresh?: () => void
  isRefreshing?: boolean
  inMenu?: boolean
}): null {
  return null
}
