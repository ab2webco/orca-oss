// ORCA-1718 stand-in: upstream's file without togglePluginsSettings, which nothing calls and our settings target cannot express.
import { useAppStore } from '@/store/index'

function navigateToPluginsSettings(): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({ pane: 'plugins', repoId: null })
  state.openSettingsPage()
}

export function openPluginsSettings(): void {
  navigateToPluginsSettings()
}

/** Settings > Plugins only switches panes; the rail's Plugins page opens Settings first. */
export function openShortcutsSettingsFromPlugins(fromRailPage: boolean): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({ pane: 'shortcuts', repoId: null })
  if (fromRailPage) {
    state.openSettingsPage()
  }
}
