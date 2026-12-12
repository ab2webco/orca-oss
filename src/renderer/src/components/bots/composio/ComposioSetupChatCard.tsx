// ORCA-1718 stand-in: our build lists no bots, so a Composio setup card shows the host's line, as upstream does for an unlisted bot.
import type { ComposioSetupCardRef } from '../../../../../shared/composio/composio-setup-card'

export function ComposioSetupChatCard({
  fallback
}: {
  card: ComposioSetupCardRef
  /** The host's line, for a bot this window can't read. */
  fallback: string
}): React.JSX.Element {
  return <p className="text-sm text-chat-foreground-faint">{fallback}</p>
}
