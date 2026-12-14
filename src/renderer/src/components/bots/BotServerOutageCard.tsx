// ORCA-1718 stand-in: our build has no bot pages, so no bot server outage card replaces a composer.
import type { NativeChatHostOutage } from '@/components/native-chat/host-access/use-native-chat-host-outage'

export function BotServerOutageCard(_props: {
  outage: NativeChatHostOutage
}): React.JSX.Element | null {
  return null
}
