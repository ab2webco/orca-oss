import { execFile } from 'node:child_process'
import { buildEncodedWslBashCommand, quoteBashString } from '../wsl-bash-command'

// Why a day: an add still in its login (here, or in another Orca profile sharing
// this WSL home) holds only the marker until the login ends.
const ORPHAN_MIN_AGE_MINUTES = 24 * 60
const SAFE_ACCOUNT_ID = /^[0-9A-Za-z-]+$/

/**
 * Bash that removes `<id>/auth` dirs under the managed root which hold only their
 * own marker, belong to no registered account and are over a day old. Prints
 * each removed id. A registered account always holds more than the marker.
 */
export function buildOrphanWslAuthSweepScript(registeredIds: readonly string[]): string {
  const keep = registeredIds.filter((id) => SAFE_ACCOUNT_ID.test(id)).join(' ')
  return [
    'set -u',
    'root="${HOME%/}/.local/share/orca/claude-accounts"',
    `keep=${quoteBashString(` ${keep} `)}`,
    '[ -d "$root" ] && [ ! -L "$root" ] || exit 0',
    'for dir in "$root"/*; do',
    '  id="${dir##*/}"',
    '  case "$id" in ""|*[!0-9A-Za-z-]*) continue ;; esac',
    '  case "$keep" in *" $id "*) continue ;; esac',
    '  auth="$dir/auth"',
    '  marker="$auth/.orca-managed-claude-auth"',
    '  [ -d "$dir" ] && [ ! -L "$dir" ] && [ -d "$auth" ] && [ ! -L "$auth" ] || continue',
    '  [ -f "$marker" ] && [ ! -L "$marker" ] || continue',
    '  [ "$(ls -A "$dir")" = "auth" ] || continue',
    '  [ "$(ls -A "$auth")" = ".orca-managed-claude-auth" ] || continue',
    '  [ "$(cat "$marker")" = "$id" ] || continue',
    `  [ -n "$(find "$marker" -mmin +${ORPHAN_MIN_AGE_MINUTES})" ] || continue`,
    '  rm -rf -- "$dir" && printf "%s\\n" "$id"',
    'done'
  ].join('\n')
}

export function parseOrphanWslAuthSweepOutput(stdout: string): string[] {
  return stdout
    .replaceAll(String.fromCharCode(0), '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

/** Removes orphan auth dirs in one distro; resolves the removed ids, or none on any failure. */
export function sweepOrphanWslClaudeAuthDirs(
  distro: string,
  registeredIds: readonly string[]
): Promise<string[]> {
  const script = buildOrphanWslAuthSweepScript(registeredIds)
  return new Promise((resolve) => {
    execFile(
      'wsl.exe',
      ['-d', distro, '--', 'bash', '-lc', buildEncodedWslBashCommand(script)],
      { encoding: 'utf-8', timeout: 15_000, windowsHide: true },
      (error, stdout) => resolve(error ? [] : parseOrphanWslAuthSweepOutput(String(stdout)))
    )
  })
}
