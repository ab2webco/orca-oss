// ORCA-1718 stand-in: upstream's tool error wording and Remove call; our build starts no tool sign-ins to refuse a paste.
import { callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { isMcpServerTypedFailureCode } from '../../../../shared/mcp-servers/mcp-servers'
import { botErrorMessage, botFailureMessage } from './bot-presentation'

/** The host's own words for a refused tool change (a taken name, a wrong address), else the generic line. */
export function botToolErrorMessage(error: unknown): string {
  const coded = botFailureMessage(error)
  if (coded) {
    return coded
  }
  return error instanceof RuntimeRpcCallError &&
    (error.code === 'runtime_error' || isMcpServerTypedFailureCode(error.code)) &&
    error.message
    ? error.message
    : botErrorMessage(error)
}

export async function removeBotTool(bot: BotRef, name: string): Promise<void> {
  await callBotRpc(bot, 'bots.tools.remove', { botId: bot.id, name })
}
