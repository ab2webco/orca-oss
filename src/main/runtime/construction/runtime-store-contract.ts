// Ours at upstream's path: only what the agent CLI update reads of the runtime store.
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

export type RuntimeStore = {
  getSettings(): GlobalSettings
  updateSettingsAndFlush?(
    updates: Partial<GlobalSettings>,
    options?: { notifyListeners?: boolean; shouldUpdate?: (current: GlobalSettings) => boolean }
  ): Promise<GlobalSettings>
}
