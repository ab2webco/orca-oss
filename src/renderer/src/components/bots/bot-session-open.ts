// ORCA-1718 stand-in: our build has no bot homes, so there is no bot chat to open.
import type { BotOnHost, BotRef } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'

/** A bot's home as the catalog stamps it: on the host that listed the bot, not only this computer. */
type BotHome = Pick<Bot, 'folderWorkspaceId'> & BotOnHost

// Unreachable: its callers act for a listed bot, which our build never has.
export function openBotSession(bot: BotHome & BotRef, sessionId: string): void
export function openBotSession(bot: Bot, sessionId: string, workspaceId?: string): void
export function openBotSession(
  _bot: Bot | (BotHome & BotRef),
  _sessionId: string,
  _workspaceId?: string
): void {}
