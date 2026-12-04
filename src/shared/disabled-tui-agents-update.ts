import type { GlobalSettings } from './global-settings-types'
import { normalizeDisabledTuiAgents } from './tui-agent-selection'

/** A `disabledTuiAgents` write, normalized, with the import record it ends. */
export function sanitizeDisabledTuiAgentsUpdate(
  value: unknown,
  current: Pick<GlobalSettings, 'claudeAgentTeamsDisabledByImport'> | null | undefined
): Pick<GlobalSettings, 'disabledTuiAgents' | 'claudeAgentTeamsDisabledByImport'> {
  const disabledTuiAgents = normalizeDisabledTuiAgents(value)
  // Why: once Agent Teams is back on, a later off is the user's choice, not the import's.
  return current?.claudeAgentTeamsDisabledByImport === true &&
    !disabledTuiAgents.includes('claude-agent-teams')
    ? { disabledTuiAgents, claudeAgentTeamsDisabledByImport: false }
    : { disabledTuiAgents }
}
