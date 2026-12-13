import { z } from 'zod'
import type { TuiAgent } from './tui-agent'
import { isTuiAgent } from './tui-agent-config'
import { terminalTabLaunchAgentFields } from './terminal-tab-launch-agent'

/** A restored idle agent tab keeps its provider icon before any hook fires; an unknown id
 *  is dropped rather than failing the whole-session parse. */
export const savedTabLaunchAgentShape = {
  launchAgent: z
    .custom<TuiAgent>((v) => isTuiAgent(v))
    .optional()
    .catch(undefined),
  ownLaunchAgent: z.literal('claude-zai').optional().catch(undefined)
}

/** Older builds saved claude-zai in launchAgent itself; the tab keeps upstream's name there. */
export function splitSavedTabLaunchAgent<
  T extends { launchAgent?: TuiAgent; ownLaunchAgent?: 'claude-zai' }
>({ launchAgent, ownLaunchAgent, ...tab }: T) {
  return { ...tab, ...terminalTabLaunchAgentFields(ownLaunchAgent ?? launchAgent) }
}
