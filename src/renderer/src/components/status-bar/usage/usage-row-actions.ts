// ORCA-1718 stand-in: usage-reset redemption is not offered on our build; the exhausted-window
// check keeps upstream's rule.
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getUsageWindowSections } from '../../../../../shared/agent-usage/display/usage-provider-windows'

export function hasExhaustedUsageWindow(p: ProviderRateLimits): boolean {
  return getUsageWindowSections(p).some(
    (section) => section.window !== null && Math.round(section.window.usedPercent) >= 100
  )
}

export function canOfferReset(
  _p: ProviderRateLimits,
  _options: { canRedeemReset: boolean; isSelectedAccount?: boolean }
): boolean {
  return false
}
