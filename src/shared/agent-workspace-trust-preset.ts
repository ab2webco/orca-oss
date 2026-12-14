import type { AgentWorkspaceTrustSettings } from './agent-launch/permissions/agent-workspace-trust-decision'
import { TUI_AGENT_CONFIG, type TuiAgentConfig } from './tui-agent-config'
import type { TuiAgent } from './tui-agent'

/** The trust Orca pre-writes before an agent boots, or none when the person turned pre-trust off. */
export function workspaceTrustPreset(
  agent: TuiAgent,
  settings: Partial<AgentWorkspaceTrustSettings> | null | undefined
): TuiAgentConfig['preflightTrust'] {
  return settings?.agentWorkspaceTrustEnabled === false
    ? undefined
    : TUI_AGENT_CONFIG[agent].preflightTrust
}
