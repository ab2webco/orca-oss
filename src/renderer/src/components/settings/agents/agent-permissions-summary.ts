import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { TUI_AGENT_CONFIG } from '../../../../../shared/tui-agent-config'
import type { TuiAgent } from '../../../../../shared/tui-agent'
import {
  hasConfigurableTuiAgentPermissions,
  resolveAgentPermissionModeSummary,
  resolveNonAutoAgentPermissionMode,
  resolveTuiAgentPermissionMode,
  type AgentPermissionMode
} from '../../../../../shared/tui-agent-permissions'

type PresetMode = Exclude<AgentPermissionMode, 'mixed'>

export type AgentPermissionsSummary = {
  mode: AgentPermissionMode
  /** With Approve for me on: what the agents without it use. */
  nonAutoMode: 'manual' | 'yolo' | 'mixed'
  /** The most common mode, named when agents differ. */
  majorityMode: PresetMode | null
}

/** The New agents Permissions menu's state, read from the flags each agent launches with. */
export function summarizeAgentPermissions(
  settings: Pick<GlobalSettings, 'agentDefaultArgs' | 'agentDefaultEnv'>
): AgentPermissionsSummary {
  const source = {
    agentDefaultArgs: settings.agentDefaultArgs ?? {},
    agentDefaultEnv: settings.agentDefaultEnv ?? {}
  }
  const counts = new Map<PresetMode, number>()
  for (const agent of Object.keys(TUI_AGENT_CONFIG) as TuiAgent[]) {
    if (!hasConfigurableTuiAgentPermissions(agent)) {
      continue
    }
    const mode = resolveTuiAgentPermissionMode({
      agent,
      agentArgs: source.agentDefaultArgs[agent],
      agentEnv: source.agentDefaultEnv[agent]
    })
    if (mode !== 'mixed') {
      counts.set(mode, (counts.get(mode) ?? 0) + 1)
    }
  }
  const ranked = [...counts.entries()].sort((left, right) => right[1] - left[1])
  const tie = ranked.length > 1 && ranked[0][1] === ranked[1][1]
  return {
    mode: resolveAgentPermissionModeSummary(source),
    nonAutoMode: resolveNonAutoAgentPermissionMode(source),
    majorityMode: ranked.length > 0 && !tie ? ranked[0][0] : null
  }
}
