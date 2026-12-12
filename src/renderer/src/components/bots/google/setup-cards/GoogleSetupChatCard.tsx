// ORCA-1718 stand-in: our build lists no bots, so a Google setup card shows the host's line, as upstream does for an unlisted bot.
import type { GoogleSetupCardRef } from '../../../../../../shared/google/google-setup-card'

export function GoogleSetupChatCard({
  fallback
}: {
  card: GoogleSetupCardRef
  /** The host's line, for a bot or run this window can't read. */
  fallback: string
}): React.JSX.Element {
  return <p className="text-sm text-chat-foreground-faint">{fallback}</p>
}
