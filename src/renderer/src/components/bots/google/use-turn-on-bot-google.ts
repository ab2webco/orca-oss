// ORCA-1718 stand-in: our build has no bot Google, so turning it on never goes ahead.
import type { Bot } from '../../../../../shared/bot-types'
import type { BotOnHost } from '@/lib/bot-hosts'

/** The bot's Google as a caller read it, which the host checks a save against. */
export type GoogleBotRead = { on: boolean; accounts?: string[] }

const NEVER = async (): Promise<boolean> => false

/** Resolves whether to go ahead: never, on our build. */
export function useTurnOnBotGoogle(): (
  bot: Pick<Bot, 'id' | 'name' | 'members'> & BotOnHost,
  /** Only these accounts; absent is every account. */
  accounts?: readonly string[],
  /** The bot's Google as the caller read it: the host refuses the save if it changed meanwhile. */
  basedOn?: GoogleBotRead
) => Promise<boolean> {
  return NEVER
}
