import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { SettingsSwitchRow } from '../SettingsFormControls'

export function getAgentWorkspaceTrustTitle(t: Translate = translate): string {
  return t(
    'auto.components.settings.agent-workspace-trust-copy.title',
    'Trust the folder when Orca starts an agent'
  )
}

export function getAgentWorkspaceTrustDescription(t: Translate = translate): string {
  return t(
    'settings.agents.workspaceTrustDescription',
    'Agents Orca starts can skip their "Do you trust this folder?" prompt, so the project\'s agent hooks and settings run right away. Turn this off to let agents always ask. An agent that asks while running without you watching, such as an orchestration worker, waits until you answer in its terminal. Folders already trusted stay trusted.'
  )
}

/** Upstream 1.4.309's folder trust switch; main skips every trust write Orca makes before a launch while it is off. */
export function AgentWorkspaceTrustSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const enabled = settings.agentWorkspaceTrustEnabled !== false
  return (
    <SettingsSwitchRow
      label={getAgentWorkspaceTrustTitle(t)}
      description={getAgentWorkspaceTrustDescription(t)}
      checked={enabled}
      onChange={() => void updateSettings({ agentWorkspaceTrustEnabled: !enabled })}
      ariaLabel={getAgentWorkspaceTrustTitle(t)}
    />
  )
}
