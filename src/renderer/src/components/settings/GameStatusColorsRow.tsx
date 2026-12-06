import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { SettingsRow } from './SettingsFormControls'
import { STATUS_COLORS_SETTING_ID } from './status-colors-setting-target'

/** The team pages' way to the one global set of status colours in Appearance (ORCA-1182). */
export function GameStatusColorsRow(): React.JSX.Element {
  return (
    <SettingsRow
      label={translate('settings.appearance.statusColors.title', 'Status colors')}
      control={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            useAppStore.getState().openSettingsTarget({
              pane: 'appearance',
              repoId: null,
              sectionId: STATUS_COLORS_SETTING_ID
            })
          }
        >
          {translate('auto.components.settings.GameStatusColorsRow.change', 'Change status colors')}
        </Button>
      }
    />
  )
}
