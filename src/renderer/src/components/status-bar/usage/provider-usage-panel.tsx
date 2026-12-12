// ORCA-1718 stand-in: the provider icon and credit-expiry words upstream's usage card uses.
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { ClaudeIcon, OpenAIIcon, OpenCodeGoIcon } from '../accounts/provider-icons'
import { validResetAt } from './usage-reset-caption'

const AGENT_ICON_PROVIDERS = [
  'gemini',
  'kimi',
  'antigravity',
  'grok',
  'zcode',
  'muse',
  'cursor',
  'copilot'
] as const

function compactResetDuration(ms: number, t: Translate): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes <= 0) {
    return 'now'
  }
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const minute = t('auto.components.status.bar.StatusBar.resetMinuteSuffix', 'm')
  const hour = t('auto.components.status.bar.StatusBar.resetHourSuffix', 'h')
  const day = t('auto.components.status.bar.StatusBar.resetDaySuffix', 'd')
  if (days > 0) {
    return hours > 0 ? `${days}${day} ${hours}${hour}` : `${days}${day}`
  }
  if (hours > 0) {
    const rest = minutes % 60
    return rest > 0 ? `${hours}${hour} ${rest}${minute}` : `${hours}${hour}`
  }
  return `${minutes}${minute}`
}

export function formatResetCreditExpiry(
  expiresAt: number | null | undefined,
  count: number,
  t: Translate = translate
): string | null {
  // Why truthy: a zero expiry has always meant none reported.
  if (!expiresAt || validResetAt(expiresAt) === null) {
    return null
  }
  const duration = compactResetDuration(expiresAt - Date.now(), t)
  if (duration === 'now') {
    return count > 1
      ? t('auto.components.status.bar.tooltip.7ec6e030a0', 'Next expires now')
      : t('auto.components.status.bar.tooltip.d1e442a9e5', 'Expires now')
  }
  return count > 1
    ? t('auto.components.status.bar.tooltip.6cf9eaed10', 'Next expires in {{value0}}', {
        value0: duration
      })
    : t('auto.components.status.bar.tooltip.20ad66aed1', 'Expires in {{value0}}', {
        value0: duration
      })
}

export function ProviderIcon({
  provider,
  size = 13
}: {
  provider: string
  size?: number
}): React.JSX.Element {
  if (provider === 'codex') {
    return <OpenAIIcon size={size} />
  }
  if (provider === 'opencode-go') {
    return <OpenCodeGoIcon size={size} />
  }
  if (provider === 'deepseek') {
    return <AgentIcon agent="dsh" size={size} />
  }
  const agent = AGENT_ICON_PROVIDERS.find((entry) => entry === provider)
  if (agent) {
    return <AgentIcon agent={agent} size={size} />
  }
  return <ClaudeIcon size={size} />
}
