// ORCA-1718 stand-in: the usage-limit card shows this only when the chat's backend reports
// `canSwitchAccount`, which ours does once a structured chat can switch accounts (plan step 6).
import type React from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ChatAccountAction } from './ProviderAccountChatButton'

export type ClaudeSwitcherMenuProps = {
  claude: ProviderRateLimits | null
  iconOnly?: boolean
  asSubmenu?: boolean
  triggerContent?: React.ReactNode
  renderTriggerContent?: (rowAction: React.ReactNode) => React.ReactNode
  chatAction: ChatAccountAction
}

export function ClaudeSwitcherMenu(_props: ClaudeSwitcherMenuProps): null {
  return null
}
