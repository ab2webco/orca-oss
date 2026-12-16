// Upstream 1.4.309's AgentCliUpdateCheckSetting (from its AgentsPane), in its own file here.
import { Lock } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import {
  agentCliPolicy,
  agentCliUpdateSettingsForMode,
  effectiveAgentCliUpdateMode,
  type AgentCliUpdateMode
} from '../../../../../shared/updater/agent-cli-update-mode'
import {
  getOrcaCloudTeamCapabilities,
  managesUpdates
} from '../../../../../shared/orca-profiles/orca-cloud-team-policy'
import { isPairedWebClientWindow } from '@/lib/desktop-window-chrome'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SearchableSetting } from '../SearchableSetting'
import { SettingsRow, SettingsSegmentedControl } from '../SettingsFormControls'
import {
  getAgentCliUpdateCheckDescription,
  getAgentCliUpdateCheckSearchKeywords,
  getAgentCliUpdateCheckTitle
} from './behavior/agent-cli-update-check-copy'

export function AgentCliUpdateCheckSetting({ settings }: { settings: GlobalSettings }) {
  const t = useTranslate()
  const [saving, setSaving] = useState(false)
  const paired = isPairedWebClientWindow()
  const policy = useAppStore((s) => agentCliPolicy(s.orcaProfileAuthStatus))
  const veto = useAppStore((s) =>
    managesUpdates(getOrcaCloudTeamCapabilities(s.orcaProfileAuthStatus)?.teamPolicy)
  )
  const locked = policy !== 'member'
  const title = getAgentCliUpdateCheckTitle(t)
  const mode = effectiveAgentCliUpdateMode(settings, policy)
  const description = locked ? (
    <span className="inline-flex items-center gap-1">
      <Lock aria-hidden className="size-3" />
      {policy === 'pending'
        ? t('agentCliUpdate.waiting', 'Waiting for team policy')
        : t('agentCliUpdate.managed', 'Managed by your team')}
    </span>
  ) : veto ? (
    t('agentCliUpdate.policy', 'Your team manages updates')
  ) : mode === 'off' ? (
    t('agentCliUpdate.offHelp', 'Orca won’t check for CLI updates')
  ) : mode === 'auto' && !paired ? (
    getAgentCliUpdateCheckDescription(t)
  ) : (
    t('agentCliUpdate.remindHelp', 'Show a reminder when updates are available')
  )
  const labels = {
    off: t('settings.automaticUpdates.modeOff', 'Off'),
    remind: t('agentCliUpdate.remind', 'Update reminder'),
    auto: t('agentCliUpdate.auto', 'Auto-update')
  }
  const modes: AgentCliUpdateMode[] =
    paired && !locked ? ['off', 'remind'] : ['off', 'remind', 'auto']
  const select = async (next: AgentCliUpdateMode) => {
    if (locked || agentCliPolicy(useAppStore.getState().orcaProfileAuthStatus) !== 'member') {
      return
    }
    setSaving(true)
    try {
      await useAppStore
        .getState()
        .updateSettingsOrThrow(
          paired ? { checkAgentCliUpdates: next !== 'off' } : agentCliUpdateSettingsForMode(next)
        )
    } catch {
      toast.error(t('settings.automaticUpdates.saveFailed', 'Could not save automatic updates.'))
    }
    setSaving(false)
  }
  return (
    <SearchableSetting
      title={title}
      description={getAgentCliUpdateCheckDescription(t)}
      keywords={getAgentCliUpdateCheckSearchKeywords()}
    >
      <SettingsRow
        label={title}
        description={description}
        control={
          <SettingsSegmentedControl<AgentCliUpdateMode>
            size="sm"
            ariaLabel={title}
            value={paired && !locked && mode === 'auto' ? 'remind' : mode}
            onChange={select}
            options={modes.map((value) => ({
              value,
              label: labels[value],
              disabled: locked || saving || (value === 'auto' && veto)
            }))}
          />
        }
      />
    </SearchableSetting>
  )
}
