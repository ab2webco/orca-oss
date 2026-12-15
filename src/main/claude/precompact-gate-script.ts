import { posixGateScript } from './precompact-gate-posix'
import { windowsGateScript } from './precompact-gate-powershell'

// The PreCompact gate (ORCA-1030, ORCA-1753): Claude Code 2.1.325 asks it before each automatic
// compaction and skips that compaction on exit 2, quietly, without tripping its failure breaker.
// Its bands come from the session's effective auto-compact window (precompact-gate-bands.ts):
//   CLAUDE_CODE_AUTO_COMPACT_WINDOW, else the first settings file that names a usable window
//   (managed, project local, project, user; a model's own entry before the file's top level).
// With none, or "auto", Claude Code's window may come from the account or an experiment, so it
// allows, as it does when CLAUDE_AUTOCOMPACT_PCT_OVERRIDE moves Claude's own compaction point.
// Any read or parse failure, or an unknown model, allows, so the gate can only ever delay a compaction.

/** `local` picks the current OS shape; `posix` forces the .sh body for SSH and WSL remotes. */
export function getPreCompactGateScript(target: 'local' | 'posix' = 'local'): string {
  return target === 'local' && process.platform === 'win32'
    ? windowsGateScript()
    : posixGateScript()
}
