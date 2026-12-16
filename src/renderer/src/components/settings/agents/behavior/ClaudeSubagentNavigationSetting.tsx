import type { GlobalSettings } from '../../../../../../shared/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsSwitchRow } from '../../SettingsFormControls'
import {
  getClaudeSubagentNavigationDescription,
  getClaudeSubagentNavigationTitle
} from './claude-subagent-navigation-copy'

/** On by default; the host binds Claude's keybindings.json and loads Orca's mod only while it is on. */
export function ClaudeSubagentNavigationSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const enabled = settings.claudeSubagentNavigationEnabled !== false
  return (
    <SettingsSwitchRow
      label={getClaudeSubagentNavigationTitle(t)}
      description={getClaudeSubagentNavigationDescription(t)}
      checked={enabled}
      onChange={() => void updateSettings({ claudeSubagentNavigationEnabled: !enabled })}
      ariaLabel={getClaudeSubagentNavigationTitle(t)}
    />
  )
}
