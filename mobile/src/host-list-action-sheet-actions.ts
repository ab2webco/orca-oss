import { Edit3, PowerOff, RefreshCw, Users } from 'lucide-react-native'
import type { ActionSheetAction } from './components/ActionSheetModal'
import type { ConnectionState, HostProfile } from './transport/types'
import type { SupportedUiLocale } from '../../src/shared/ui-locale'
import { homeWordsOf } from './locale/home-words'

/** Builds the home-screen host long-press menu. Edit and Remove open a second
 *  drawer, so both must defer until this sheet's native Modal has unmounted —
 *  presenting into a live one freezes the whole screen on iOS (issue #8791). */
export function getHostListActionSheetActions(args: {
  host: HostProfile | null
  state: ConnectionState
  /** Label "Connect" (not "Reconnect") when never connected this session, so the verb matches the action. */
  hasEverConnected: boolean
  onDismiss: () => void
  onReconnect: (hostId: string) => void
  onDisconnect: (hostId: string) => void
  onOpenAccounts: (hostId: string) => void
  onEdit: (hostId: string) => void
  onRemove: (host: HostProfile) => void
  locale?: SupportedUiLocale
}): ActionSheetAction[] {
  const { host } = args
  const words = homeWordsOf(args.locale ?? 'en')
  if (!host) {
    return []
  }
  const isLive =
    args.state === 'connected' ||
    args.state === 'connecting' ||
    args.state === 'handshaking' ||
    args.state === 'reconnecting'

  return [
    {
      label: args.hasEverConnected && isLive ? words.reconnect : words.connect,
      icon: RefreshCw,
      onPress: () => {
        args.onDismiss()
        args.onReconnect(host.id)
      }
    },
    ...(isLive
      ? [
          {
            label: words.disconnect,
            icon: PowerOff,
            onPress: () => {
              args.onDismiss()
              args.onDisconnect(host.id)
            }
          }
        ]
      : []),
    // Why here and not only the home card: that card renders off an accounts snapshot,
    // so a host whose snapshot never arrives has no route to the screen at all.
    ...(isLive
      ? [
          {
            label: words.accounts,
            icon: Users,
            onPress: () => {
              args.onDismiss()
              args.onOpenAccounts(host.id)
            }
          }
        ]
      : []),
    {
      label: words.editHost,
      icon: Edit3,
      closeBeforePress: true,
      onPress: () => {
        args.onDismiss()
        args.onEdit(host.id)
      }
    },
    {
      label: words.remove,
      destructive: true,
      closeBeforePress: true,
      onPress: () => {
        args.onRemove(host)
      }
    }
  ]
}
