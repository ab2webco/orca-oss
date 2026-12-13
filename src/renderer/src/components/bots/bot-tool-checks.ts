// ORCA-1718 stand-in: our build has no bot tools, so a bot's tools never finish loading.
import type { BotRef } from '@/lib/bot-hosts'
import type { BotToolProblem, BotTools } from '../../../../shared/bot-tools'

export type BotToolsView =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; tools: BotTools; problems: Record<string, BotToolProblem> }

/** What a reader learns of the tools' state; every kind reads nothing on our build. */
export type BotToolsCheck = 'check' | 'apps' | 'finished' | 'none'

const LOADING = { view: { status: 'loading' } } as const

/** Loading for good: a card that waits on the tools shows none of its actions. */
export function useBotTools(
  _bot: BotRef | null,
  _check: BotToolsCheck = 'check'
): {
  view: BotToolsView
} {
  return LOADING
}
