// ORCA-1718 stand-in: our build has no bots, so no bot has any activity to read.
import type { Bot } from '../../../../shared/bot-types'
import type { BotActivity } from '../../../../shared/bots/bot-activity-model'

export const NO_ACTIVITY: BotActivity = {
  workers: [],
  inProgress: [],
  completed: [],
  automations: [],
  waits: []
}

/** Activity as its host read it; `readAt` is taken before its automations are, absent from older hosts. */
export type BotActivityRead = BotActivity & { readAt?: number }

export function useBotActivity(_bot: Bot | null): BotActivity {
  return NO_ACTIVITY
}

/** The same read, null until it lands: never, on our build. */
export function useBotActivityRead(_bot: Bot | null): BotActivityRead | null {
  return null
}
