// Upstream's settings:set rule for Agent CLI updates: the mode and the older on/off switch are
// always written together, and only main marks the auto-update prompt as seen.
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  agentCliUpdateSettingsForMode,
  resolveAgentCliUpdateMode
} from '../../../shared/updater/agent-cli-update-mode'

export function normalizeAgentCliUpdateWrite(args: Partial<GlobalSettings>): void {
  delete args.agentCliAutoUpdatePromptSeen
  if ('agentCliUpdateMode' in args || 'checkAgentCliUpdates' in args) {
    Object.assign(args, agentCliUpdateSettingsForMode(resolveAgentCliUpdateMode(args)))
  }
}
