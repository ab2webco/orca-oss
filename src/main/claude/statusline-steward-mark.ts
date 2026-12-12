/**
 * Orca's half of the status line's steward mark (ORCA-1692): the last move the steward made in a
 * pane, as the line the script prints for five minutes after it.
 *
 * Why a file in the temp dir, as the reset countdown: the script is pure shell builtins over stdin
 * and cannot reach Orca's state. Why the file carries its own expiry: Orca clears it on a timer,
 * but a crash between a move and the timer would leave a mark claiming a move from hours ago, and a
 * line that lies is worse than none. The posix script checks the expiry; cmd has no epoch clock
 * without a subprocess, so it trusts the timer and the clear on the next report.
 *
 * Why local panes only: a pane on an SSH host runs its script there, where this file does not
 * exist, so its line shows nothing, never a stale or wrong mark. The remote host publishes through
 * its own channel (ORCA-1692, PR 3).
 */

import { rmSync, writeFileSync } from 'node:fs'
import { EOL, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GameMemberSteward } from '../../shared/orchestrator-game-member-steward'
import { teamStewardOf } from '../../shared/team-panel-steward'
import {
  TEAM_STEWARD_RECENT_MS,
  teamStewardStatusMarkOf,
  teamStewardStatusMarkText
} from '../../shared/team-steward-recent'

export const STATUSLINE_STEWARD_FILE_PREFIX = 'orca-claude-statusline-steward-'
const KEY_PATTERN = /^[A-Za-z0-9._-]+$/
const isWindows = (): boolean => process.platform === 'win32'

/** The script's key for a pane: the leaf after the last `:`, as its `ORCA_PANE_KEY##*:`. */
export function statuslineStewardPaneKey(paneKey: string): string | null {
  const leaf = paneKey.slice(paneKey.lastIndexOf(':') + 1)
  return leaf.length > 0 && leaf.length <= 64 && KEY_PATTERN.test(leaf) ? leaf : null
}

export function statuslineStewardMarkPath(paneKey: string): string | null {
  const key = statuslineStewardPaneKey(paneKey)
  return key
    ? join(tmpdir(), `${STATUSLINE_STEWARD_FILE_PREFIX}${key}${isWindows() ? '.tmp' : ''}`)
    : null
}

const clockOf = (at: number): string =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(at))

/** `<expiry epoch seconds> <columns> <text>`, or null when the steward has nothing recent. */
export function statuslineStewardFileText(
  steward: GameMemberSteward | null,
  now: number,
  ascii: boolean = isWindows()
): string | null {
  const steps = steward ? (teamStewardOf(steward).steward?.steps ?? []) : []
  const mark = teamStewardStatusMarkOf(steps, now, clockOf)
  const last = steps.findLast((one) => one.applied && one.lift !== 'same')
  if (!mark || !last) {
    return null
  }
  const { text, columns } = teamStewardStatusMarkText(mark, ascii)
  const expires = Math.ceil((last.at + TEAM_STEWARD_RECENT_MS) / 1000)
  return `${expires} ${columns} ${text}${EOL}`
}

const timers = new Map<string, NodeJS.Timeout>()

function clear(paneKey: string, path: string): void {
  clearTimeout(timers.get(paneKey))
  timers.delete(paneKey)
  try {
    rmSync(path, { force: true })
  } catch {
    // Best-effort: an unremovable file still expires by its own timestamp on posix.
  }
}

/** Writes the pane's mark while its last move is recent, and clears it when it ages out. */
export function publishStatuslineStewardMark(
  paneKey: string,
  steward: GameMemberSteward | null,
  now: number = Date.now()
): void {
  const path = statuslineStewardMarkPath(paneKey)
  if (!path) {
    return
  }
  const text = statuslineStewardFileText(steward, now)
  if (text === null) {
    clear(paneKey, path)
    return
  }
  try {
    writeFileSync(path, text)
  } catch {
    return
  }
  clearTimeout(timers.get(paneKey))
  const last = Number(text.split(' ', 1)[0]) * 1000
  const timer = setTimeout(() => clear(paneKey, path), Math.max(0, last - now) + 1000)
  timer.unref()
  timers.set(paneKey, timer)
}
