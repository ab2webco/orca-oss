// ORCA-1718 stand-in: our build has no bot settings or bot pages, so neither opens.
import type { Bot } from '../../../../shared/bot-types'

/** One drill-in of a bot's settings view, or Memory on its History; absent opens the root. */
export type BotSettingsPlace =
  | 'agent'
  | 'permissions'
  | 'computer'
  | 'look-around'
  | 'tidy-up'
  | 'soul'
  | 'memory'
  | 'connectors'
  | 'who-can-ask'
  | 'tools'
  | 'skills'
  | 'sharing'
  | 'memory-history'

// Unreachable: its callers are notes and cards a bot writes into its own chats, which our build never has.
export function openBotSettings(_botId: string, _place?: BotSettingsPlace): void {}

/** The bot's page with its Connectors tab showing; false: its page can't open, as on our build. */
export function openBotConnectorsTab(_bot: Bot, _entryKey?: string): boolean {
  return false
}
