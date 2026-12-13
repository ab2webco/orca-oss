import type { TerminalTab } from './terminal-tab-types'
import type { TuiAgent } from './tui-agent'
import { toUpstreamTuiAgent } from './tui-agent-upstream-boundary'

/** The agent Orca launched in the tab, our own included: read this, never launchAgent, to relaunch or resume. */
export function terminalTabLaunchAgent(
  tab: Pick<TerminalTab, 'launchAgent' | 'ownLaunchAgent'> | null | undefined
): TuiAgent | undefined {
  return tab?.ownLaunchAgent ?? tab?.launchAgent
}

/** Tab fields for a launched agent: upstream's name in launchAgent, ours beside it. */
export function terminalTabLaunchAgentFields(
  agent: TuiAgent | null | undefined
): Pick<TerminalTab, 'launchAgent' | 'ownLaunchAgent'> {
  if (!agent) {
    return {}
  }
  return agent === 'claude-zai'
    ? { launchAgent: toUpstreamTuiAgent(agent), ownLaunchAgent: agent }
    : { launchAgent: agent }
}
