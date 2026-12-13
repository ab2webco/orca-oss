import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { GlobalSettings as UpstreamGlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeAppIconId } from '../../../../shared/app-icon'

export type LegacyTerminalScrollbackSettingsUpdate = Partial<GlobalSettings> & {
  terminalScrollbackBytes?: unknown
}

/** A settings change from our code or from upstream's copied code, whose app icon ids include 'custom'. */
export type GlobalSettingsUpdate = Partial<GlobalSettings> | Partial<UpstreamGlobalSettings>

/** Upstream's update as ours: an app icon we do not offer falls back to the default, as main does. */
export function toOwnSettingsUpdate(updates: GlobalSettingsUpdate): Partial<GlobalSettings> {
  if (updates.appIcon === undefined) {
    return updates as Partial<GlobalSettings>
  }
  return { ...updates, appIcon: normalizeAppIconId(updates.appIcon) } as Partial<GlobalSettings>
}
