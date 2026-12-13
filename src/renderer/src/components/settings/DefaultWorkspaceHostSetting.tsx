import type React from 'react'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import { normalizeExecutionHostId } from '../../../../shared/execution-host'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { SearchableSetting } from './SearchableSetting'
import { useSidebarHostScopeOptions } from '../sidebar/use-sidebar-host-scope-options'
import { getDefaultWorkspaceHostId } from '@/lib/default-workspace-host'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { translate } from '@/i18n/i18n'

const AUTOMATIC_VALUE = 'automatic'

type DefaultWorkspaceHostSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

export function DefaultWorkspaceHostSetting({
  settings,
  updateSettings
}: DefaultWorkspaceHostSettingProps): React.JSX.Element {
  const { hostOptions } = useSidebarHostScopeOptions()
  const selectedHostId = getDefaultWorkspaceHostId(settings)
  // Why: a host removed from Orca stays visible as the saved choice instead of reading as Automatic.
  const savedHostIsMissing =
    selectedHostId !== null && !hostOptions.some((host) => host.id === selectedHostId)
  const title = translate(
    'auto.components.settings.DefaultWorkspaceHostSetting.title',
    'Default Host for New Workspaces'
  )

  return (
    <SearchableSetting
      title={title}
      description={translate(
        'auto.components.settings.DefaultWorkspaceHostSetting.searchDescription',
        'Choose this computer, a paired Orca server or an SSH host for new workspaces.'
      )}
      keywords={['host', 'ssh', 'server', 'remote', 'runtime', 'worktree', 'run on', 'default']}
      className="flex items-start justify-between gap-4 py-2"
    >
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor="default-workspace-host">{title}</Label>
        <p className="text-xs text-muted-foreground">
          {translate(
            'auto.components.settings.DefaultWorkspaceHostSetting.description',
            'New workspaces open on this host when their project is set up there. A sidebar narrowed to one host still wins.'
          )}
        </p>
      </div>
      <Select
        value={selectedHostId ?? AUTOMATIC_VALUE}
        onValueChange={(value) =>
          updateSettings({
            defaultWorkspaceHostId:
              value === AUTOMATIC_VALUE ? null : normalizeExecutionHostId(value)
          })
        }
      >
        <SelectTrigger id="default-workspace-host" size="sm" className="w-48 shrink-0 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTOMATIC_VALUE} className="text-xs">
            {translate(
              'auto.components.settings.DefaultWorkspaceHostSetting.automatic',
              'Automatic'
            )}
          </SelectItem>
          {hostOptions.map((host) => (
            <SelectItem key={host.id} value={host.id} className="text-xs">
              {host.label}
            </SelectItem>
          ))}
          {savedHostIsMissing ? (
            <SelectItem value={selectedHostId} className="text-xs">
              {translate(
                'auto.components.settings.DefaultWorkspaceHostSetting.missingHost',
                '{{host}} (not available)',
                { host: hostDisplayLabel(selectedHostId) }
              )}
            </SelectItem>
          ) : null}
        </SelectContent>
      </Select>
    </SearchableSetting>
  )
}
