// ORCA-1718 stand-in: our build has no connectors to set up, so there are no setup dialogs.
import type { Bot } from '../../../../shared/bot-types'
import type { BotConnectorId } from './bot-connector-descriptions'

/** Each account connector's own setup; none on our build. */
export function useConnectorSetup(_bot: Bot): {
  // Unreachable: the offer cards that call it render only for a listed bot, which our build never has.
  start: (connector: BotConnectorId, options?: { workspace?: string }) => void
  dialogs: React.JSX.Element | null
} {
  return { start: () => {}, dialogs: null }
}
