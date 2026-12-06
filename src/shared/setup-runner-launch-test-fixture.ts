// Why: a literal copy, not an import of the source guard, so changing that guard fails every pin.
const MISSING_RUNNER_GUARD_LITERAL =
  '[ -f "$1" ] || { echo "Orca: runner script not found: $1 (it was removed after this tab was queued, for example with its worktree)" >&2; exit 127; }; exec bash "$1"'

/** The exact POSIX runner launch, given the runner path already quoted for the shell. */
export function guardedBashLaunch(quotedRunnerPath: string): string {
  return `bash -c '${MISSING_RUNNER_GUARD_LITERAL}' orca-runner ${quotedRunnerPath}`
}

/** How `text` reads once it is nested inside an outer single-quoted `bash -lc '…'`. */
export function nestedInSingleQuotes(text: string): string {
  return text.replaceAll("'", "'\\''")
}
