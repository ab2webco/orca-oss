// ORCA-1718 stand-in: our build has no bot Google, so a signed-in account is never granted to a bot.
import { botHostTarget, type BotRef } from '@/lib/bot-hosts'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { Bot } from '../../../../../shared/bot-types'
import type { GoogleBotRead } from './use-turn-on-bot-google'

/** False: not granted. */
export async function giveBotGoogleAccount<
  T extends BotRef & Pick<Bot, 'google' | 'googleAccounts'>
>(
  _stale: T,
  _email: string,
  _turnOn: (bot: T, accounts: readonly string[], basedOn: GoogleBotRead) => Promise<boolean>,
  _readFresh: (bot: T) => Promise<T>,
  _retried = false
): Promise<boolean> {
  return false
}

/** The bot as its host lists it right now: a read of its own, never the last list shown. */
export async function readFreshBot(bot: BotRef): Promise<Bot> {
  const { bots } = await callRuntimeRpc<{ bots: Bot[] }>(botHostTarget(bot.hostId), 'bots.list')
  const fresh = bots.find((entry) => entry.id === bot.id)
  if (!fresh) {
    throw new Error('bot_not_listed')
  }
  return fresh
}
