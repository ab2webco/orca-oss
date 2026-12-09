import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { SettingsSearchEntry } from './settings-search'
import { translate } from '@/i18n/i18n'
import { Label } from '../ui/label'
import { SearchableSetting } from './SearchableSetting'
import { SettingsSwitch } from './SettingsFormControls'
import { translateSearchKeyword } from './settings-search-keywords'

export function getTeamSidebarSearchEntry(): SettingsSearchEntry {
  return {
    title: translate('auto.components.settings.experimental.teamSidebar.title', 'Team sidebar'),
    description: translate(
      'auto.components.settings.experimental.teamSidebar.description',
      'Left sidebar led by the lead, its members by host, the merge queue and projects, with an icon rail.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.experimental.search.0d24759f14',
        'experimental'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.experimental.search.teamSidebar.team',
        'team'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.experimental.search.teamSidebar.rail',
        'rail'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.experimental.search.teamSidebar.lead',
        'lead'
      )
    ]
  }
}

export function TeamSidebarExperimentalSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const enabled = settings.experimentalTeamSidebar === true
  const entry = getTeamSidebarSearchEntry()
  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
      className="space-y-3 py-2"
      id="experimental-team-sidebar"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 shrink space-y-0.5">
          <Label>{entry.title}</Label>
          <p className="text-xs text-muted-foreground">{entry.description}</p>
        </div>
        <SettingsSwitch
          checked={enabled}
          ariaLabel={translate(
            'auto.components.settings.experimental.teamSidebar.toggle',
            'Toggle Team sidebar'
          )}
          onChange={() => updateSettings({ experimentalTeamSidebar: !enabled })}
        />
      </div>
    </SearchableSetting>
  )
}
