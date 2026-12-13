// ORCA-1718 stand-in: usage-reset redemption is not offered on our build (canOfferReset is false).
import type React from 'react'

export function CodexResetCredits(_props: {
  resetCreditCount: number
  resetCreditExpiry: string | null
  canRedeemReset: boolean
  isRedeemingReset: boolean
  resetFailed?: boolean
  disabled?: boolean
  onReset: () => void
  renderAction?: (action: React.ReactElement) => React.ReactNode
  unsupportedRuntime?: unknown
  availableLabel?: string
  actionTooltip?: string
}): null {
  return null
}

export function CodexResetConfirmation(_props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  skipFutureResetConfirm: boolean
  onSkipChange: (skip: boolean) => void
  isRedeemingReset: boolean
  onConfirm: () => void | Promise<void>
  accountLabel?: string
  hostLabel?: string
  title?: string
  description?: string
  options?: readonly unknown[]
  selectedOption?: string
  onOptionChange?: (value: string) => void
  showSkipConfirm?: boolean
}): null {
  return null
}
