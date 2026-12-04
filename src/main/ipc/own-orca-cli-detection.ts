import { resolveOrcaCliAbsolutePath } from '../cli/orca-cli-absolute-path'
import { runningOrcaApp } from '../runtime/running-orca-app'

/** Detection commands this app's own launcher already serves in its panes, without a PATH install. */
export function detectOwnOrcaCliCommands(platform: NodeJS.Platform): string[] {
  // Why macOS only: its panes prepend the launcher's dir, which holds `orca`, the Agent Teams launch
  // command; Linux panes launch `orca-ide`, which only a CLI install puts on PATH.
  if (platform !== 'darwin') {
    return []
  }
  return resolveOrcaCliAbsolutePath(runningOrcaApp()) ? ['orca'] : []
}
