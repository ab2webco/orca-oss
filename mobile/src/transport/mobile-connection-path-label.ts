import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import { connectionLabelOf } from '../locale/home-words'
import type { MobileConnectionPath } from './stable-logical-rpc-client'

export function mobileConnectionPathLabel(
  path: MobileConnectionPath,
  locale: SupportedUiLocale = 'en'
): string {
  if (path === 'relay') {
    return connectionLabelOf('Orca Relay', locale)
  }
  return connectionLabelOf(path === 'tailscale' ? 'Direct · Tailscale' : 'Direct · LAN', locale)
}
