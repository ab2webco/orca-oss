// ORCA-1718 stand-in: our build keeps no bot item lists; an item is read only by asking its host, as upstream does.
import { callBotRpc, type BotRef } from '@/lib/bot-hosts'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'

/** The item as the bot's last Items read had it: never read on our build. */
export function botItemLastRead(_bot: BotRef, _uid: string): BotItem | null {
  return null
}

export type BotItemShow = {
  item: BotItem
  events: BotItemEvent[]
  nextCursor?: string
  earlierCursor?: string
}

/** Events after `after`, or with `newest` the newest page (before `before`). */
export function showBotItem(
  bot: BotRef,
  uid: string,
  page: { after: string } | { newest: true; before?: string }
): Promise<BotItemShow> {
  return callBotRpc(bot, 'bots.items.owner.show', { botId: bot.id, item: uid, ...page })
}
