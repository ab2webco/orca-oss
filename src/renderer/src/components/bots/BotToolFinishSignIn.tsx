// ORCA-1718 stand-in: our build has no bot tools, so no tool sign-in waits on a pasted address.
import type { BotRef } from '@/lib/bot-hosts'

export function BotToolFinishSignIn(_props: {
  bot: BotRef
  name: string
  /** Offers the host's page again here, for a row with no room for the button. */
  openAgain?: boolean
}): React.JSX.Element | null {
  return null
}
