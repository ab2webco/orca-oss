import { rmSync } from 'node:fs'
import { getStatusLineInstallMarkerPaths, type ClaudeCompatibleHookSettings } from './hook-settings'

// Why: an Orca-level uninstall resets the opt-out memory so a later re-enable installs the statusline again.
export function clearStatusLineInstallMarkers(settings: ClaudeCompatibleHookSettings): void {
  try {
    for (const markerPath of getStatusLineInstallMarkerPaths(settings)) {
      rmSync(markerPath, { force: true })
    }
  } catch {
    // ignore — marker cleanup is best-effort
  }
}
