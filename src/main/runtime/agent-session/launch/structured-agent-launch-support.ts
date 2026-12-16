// Ours at upstream's path: the environment a chat on this host would launch an agent with, as the
// agent CLI update reads it. Upstream's chat launch checks come with the chat port (ORCA-1718).

import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { hostShellEnvironment } from '../environment/structured-agent-shell-environment'

export type LaunchEnvironmentSettings = Partial<
  Pick<GlobalSettings, 'agentDefaultEnv' | 'agentCmdOverrides'>
>

export async function resolveHostStructuredAgentLaunchEnvironment(
  agent: string,
  settings: LaunchEnvironmentSettings
): Promise<Record<string, string>> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(await hostShellEnvironment())) {
    if (typeof value === 'string') {
      env[key] = value
    }
  }
  return { ...env, ...settings.agentDefaultEnv?.[agent as TuiAgent] }
}
