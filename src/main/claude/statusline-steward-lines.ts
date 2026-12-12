import { budgetedFieldLines } from './statusline-windows-fields'
import { STATUSLINE_STEWARD_FILE_PREFIX } from './statusline-steward-mark'

// The script's half of the steward mark (ORCA-1692): read the per-pane file Orca keeps, and show
// it only while it is true. See statusline-steward-mark.ts for the format and why it is a file.

const MAX_TEXT_CHARS = 60

/**
 * Runs after the intro key exists. Why `date` only here: it forks, but only while a mark is on
 * the line, which is five minutes after a steward move, never on an ordinary tick. Why the
 * file's own columns: `${#}` counts bytes under dash and the arrow and dot are multi-byte.
 */
export function posixStewardLines(): readonly string[] {
  return [
    'orca_statusline_steward=',
    'orca_statusline_steward_w=0',
    'if [ -n "$ORCA_PANE_KEY" ] && [ -n "$orca_statusline_intro_key" ]; then',
    `  orca_statusline_steward_file="\${TMPDIR:-/tmp}/${STATUSLINE_STEWARD_FILE_PREFIX}\${orca_statusline_intro_key}"`,
    '  orca_statusline_steward_exp=',
    '  orca_statusline_steward_cols=',
    '  orca_statusline_steward_text=',
    '  if [ -r "$orca_statusline_steward_file" ]; then',
    '    read -r orca_statusline_steward_exp orca_statusline_steward_cols orca_statusline_steward_text <"$orca_statusline_steward_file" 2>/dev/null || :',
    '  fi',
    // Why canonical decimals only: a leading zero reads as octal inside $(( )) and test, as in the stamp.
    '  case "$orca_statusline_steward_exp" in 0|[1-9]|[1-9][0-9]*) ;; *) orca_statusline_steward_exp= ;; esac',
    '  case "$orca_statusline_steward_cols" in [1-9]|[1-9][0-9]) ;; *) orca_statusline_steward_cols= ;; esac',
    `  if [ -n "$orca_statusline_steward_exp" ] && [ "\${#orca_statusline_steward_exp}" -le 15 ] && [ -n "$orca_statusline_steward_cols" ] && [ -n "$orca_statusline_steward_text" ] && [ "\${#orca_statusline_steward_text}" -le ${MAX_TEXT_CHARS * 3} ]; then`,
    '    orca_statusline_steward_now=$(date +%s 2>/dev/null) || orca_statusline_steward_now=',
    '    case "$orca_statusline_steward_now" in 0|[1-9]|[1-9][0-9]*) ;; *) orca_statusline_steward_now= ;; esac',
    '    if [ -n "$orca_statusline_steward_now" ] && [ "${#orca_statusline_steward_now}" -le 15 ] && [ "$orca_statusline_steward_now" -lt "$orca_statusline_steward_exp" ]; then',
    '      orca_statusline_steward=$orca_statusline_steward_text',
    '      orca_statusline_steward_w=$orca_statusline_steward_cols',
    '    fi',
    '  fi',
    'fi'
  ]
}

/** cmd trusts the timer that clears the file: it has no epoch clock without a subprocess. */
export function windowsStewardLines(doneLabel: string): readonly string[] {
  return [
    'set "ORCA_STATUSLINE_STEWARD="',
    `if not defined ORCA_PANE_KEY goto :${doneLabel}`,
    `if not defined ORCA_STATUSLINE_INTRO_KEY goto :${doneLabel}`,
    `set "ORCA_STATUSLINE_STEWARD_FILE=%TEMP%\\${STATUSLINE_STEWARD_FILE_PREFIX}!ORCA_STATUSLINE_INTRO_KEY!.tmp"`,
    `if not exist "!ORCA_STATUSLINE_STEWARD_FILE!" goto :${doneLabel}`,
    // Why tokens 3*: the file is `<expiry> <columns> <text>`, and the text carries spaces.
    'for /f "usebackq tokens=3*" %%a in ("!ORCA_STATUSLINE_STEWARD_FILE!") do set "ORCA_STATUSLINE_STEWARD=%%a %%b"',
    // Why an allow-list: ASCII letters, digits and the mark's own punctuation; anything else is foreign.
    'if defined ORCA_STATUSLINE_STEWARD for /f "delims=+-/:.0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ " %%r in ("!ORCA_STATUSLINE_STEWARD!") do set "ORCA_STATUSLINE_STEWARD="',
    `if defined ORCA_STATUSLINE_STEWARD if not "!ORCA_STATUSLINE_STEWARD:~${MAX_TEXT_CHARS}!"=="" set "ORCA_STATUSLINE_STEWARD="`,
    `:${doneLabel}`
  ]
}

export const STATUSLINE_STEWARD_DONE_LABEL = 'orca_statusline_steward_done'

/** The cmd composition block for the mark: a budgeted field, so it falls first when columns run out. */
export const windowsStewardBlock = (nextLabel: string): string[] =>
  budgetedFieldLines('ORCA_STATUSLINE_STEWARD', '!ORCA_STATUSLINE_STEWARD!', nextLabel)
