import {
  normalizeClaudeStatusLineItemOrder,
  normalizeClaudeStatusLineItems,
  type ClaudeStatusLineItemKey,
  type ClaudeStatusLineItems
} from '../../shared/claude-statusline-items'
import { posixStewardLines, posixTrySoftLines } from './statusline-steward-lines'
import { STATUSLINE_MAX_WIDTH } from '../../shared/claude-statusline-line-model'
import {
  percentGuardLines,
  posixAccountLines,
  posixContextLines,
  posixCostLines,
  posixModelLines,
  posixProjectLines
} from './statusline-posix-fields'
import { getWindowsManagedStatusLineScript } from './statusline-script-windows'
import { posixPostLines } from './statusline-posix-post'
import {
  deriveStatusLineBarCells,
  posixContextTrendLines,
  posixGaugeFunctionLines,
  posixResetCountdownLines,
  STATUSLINE_RESET_MARK_UNICODE
} from './statusline-usage-gauge'

// Why a module-level source instead of threading the store through every install path: the
// script is written from boot install, vault pinning, and the Settings toggle alike, and all of
// them must agree on the persisted choice without each carrying a Store reference.
type ClaudeStatusLineItemsSource = () => Partial<ClaudeStatusLineItems> | undefined
let claudeStatusLineItemsSource: ClaudeStatusLineItemsSource = () => undefined

export function configureClaudeStatusLineItemsSource(source: ClaudeStatusLineItemsSource): void {
  claudeStatusLineItemsSource = source
}

type ClaudeStatusLineItemOrderSource = () => readonly ClaudeStatusLineItemKey[] | undefined
let claudeStatusLineItemOrderSource: ClaudeStatusLineItemOrderSource = () => undefined

export function configureClaudeStatusLineItemOrderSource(
  source: ClaudeStatusLineItemOrderSource
): void {
  claudeStatusLineItemOrderSource = source
}

// Why: Claude Code pipes `rate_limits` to the statusLine command on every turn; forwarding
// it gives Orca live usage without spending the OAuth usage endpoint's tight budget.
// stdout IS the user's status line, so every invocation prints model + context usage
// before any guard — only the POST is debounced; a debounced print would blank the line.
export function getManagedStatusLineScript(
  target: 'local' | 'posix' = 'local',
  items?: Partial<ClaudeStatusLineItems>,
  order?: readonly ClaudeStatusLineItemKey[]
): string {
  const resolved = normalizeClaudeStatusLineItems(items ?? claudeStatusLineItemsSource())
  const resolvedOrder = normalizeClaudeStatusLineItemOrder(
    order ?? claudeStatusLineItemOrderSource()
  )
  if (target === 'local' && process.platform === 'win32') {
    return getWindowsManagedStatusLineScript(resolved, resolvedOrder)
  }
  const cells = deriveStatusLineBarCells(resolved)
  const anyQuota = resolved.fiveHourQuota || resolved.sevenDayQuota
  const anyBar = resolved.context || anyQuota

  // The composition block for each item, emitted in the configured order. Identity fields
  // (project, model, context) use the unconditional `append`; budgeted fields use `try`, so
  // their configured order is also the order they fall in when columns run out.
  const composeBlocks: Record<ClaudeStatusLineItemKey, readonly string[]> = {
    project: ['orca_statusline_append "$orca_statusline_project" "$orca_statusline_project_w"'],
    model: ['orca_statusline_append "$orca_statusline_model" "${#orca_statusline_model}"'],
    // Why no word for "used": the bar fills as consumption grows, which says it in every language —
    // this script never reaches translate(), so an English label would clash with a Spanish UI.
    context: [
      'if [ -n "$orca_statusline_context" ]; then',
      '  orca_statusline_ctx_field="ctx ${orca_statusline_ctx_bar:+$orca_statusline_ctx_bar }${orca_statusline_context}%${orca_statusline_trend:+ $orca_statusline_trend}"',
      '  orca_statusline_ctx_w=$(( ${#orca_statusline_context} + 5 ))',
      `  if [ -n "$orca_statusline_ctx_bar" ]; then orca_statusline_ctx_w=$(( orca_statusline_ctx_w + ${cells + 1} )); fi`,
      '  if [ -n "$orca_statusline_trend" ]; then orca_statusline_ctx_w=$(( orca_statusline_ctx_w + 2 )); fi',
      '  orca_statusline_append "$orca_statusline_ctx_field" "$orca_statusline_ctx_w"',
      'fi'
    ],
    account: [
      'orca_statusline_try "$orca_statusline_account" "@$orca_statusline_account" \\',
      '  $(( orca_statusline_account_w + 1 ))'
    ],
    fiveHourQuota: [
      'orca_statusline_try "$orca_statusline_five" \\',
      '  "5h ${orca_statusline_five_bar:+$orca_statusline_five_bar }${orca_statusline_five}%" \\',
      `  $(( \${#orca_statusline_five} + ${cells + 5} ))`
    ],
    sevenDayQuota: [
      'orca_statusline_try "$orca_statusline_seven" \\',
      '  "7d ${orca_statusline_seven_bar:+$orca_statusline_seven_bar }${orca_statusline_seven}%" \\',
      `  $(( \${#orca_statusline_seven} + ${cells + 5} ))`
    ],
    cost: [
      // Why the cost is ASCII by construction: its byte length is its column width.
      'orca_statusline_try "$orca_statusline_cost" "$orca_statusline_cost" "${#orca_statusline_cost}"'
    ],
    steward: [
      'orca_statusline_try_soft "$orca_statusline_steward" "$orca_statusline_steward" \\',
      '  "$orca_statusline_steward_w"'
    ],
    resetCountdown: [
      'orca_statusline_try "$orca_statusline_reset" \\',
      `  "${STATUSLINE_RESET_MARK_UNICODE} $orca_statusline_reset" \\`,
      '  $(( ${#orca_statusline_reset} + 2 ))'
    ]
  }

  return [
    '#!/bin/sh',
    // Why: this runs on every statusline tick; builtin capture avoids replacing curl churn with cat churn.
    'payload=',
    'while IFS= read -r orca_statusline_line || [ -n "$orca_statusline_line" ]; do',
    '  payload="${payload}${orca_statusline_line}\n"',
    'done',
    'payload=${payload%?}',
    'if [ -z "$payload" ]; then',
    '  exit 0',
    'fi',
    // Why the budget resolves per tick instead of baking 96 in: the same PTY is viewed from
    // desktop and mobile, and the viewport refit rewrites cols between ticks. Claude Code
    // injects COLUMNS into this env on every invocation (v2.1.153+), so reading it is free.
    // The no-leading-zero grammar matches the cmd variant, where a leading zero would flip the
    // numeric comparison into octal; anything else falls back to the assumed ceiling.
    `orca_statusline_budget=${STATUSLINE_MAX_WIDTH}`,
    'case "${COLUMNS:-}" in',
    '  [1-9]|[1-9][0-9]|[1-9][0-9][0-9]|[1-9][0-9][0-9][0-9])',
    `    if [ "$COLUMNS" -lt ${STATUSLINE_MAX_WIDTH} ]; then`,
    '      orca_statusline_budget=$COLUMNS',
    '    fi',
    '    ;;',
    'esac',
    ...(resolved.model ? posixModelLines() : []),
    ...(resolved.context ? posixContextLines() : []),
    ...(resolved.project ? posixProjectLines() : []),
    ...(resolved.cost ? posixCostLines() : []),
    // Why bound each window at its own first `}`: five_hour and seven_day both carry
    // used_percentage, so truncating by sibling key name would break on any key reorder.
    ...(anyQuota
      ? [
          'orca_statusline_five=',
          'orca_statusline_seven=',
          'case "$payload" in',
          '  *\'"rate_limits"\'*)',
          '    orca_statusline_limits=${payload#*\'"rate_limits"\'}',
          '    for orca_statusline_window in five_hour seven_day; do',
          '      orca_statusline_pct=',
          '      case "$orca_statusline_limits" in',
          '        *"\\"${orca_statusline_window}\\""*)',
          '          orca_statusline_pct=${orca_statusline_limits#*"\\"${orca_statusline_window}\\""}',
          '          orca_statusline_pct=${orca_statusline_pct%%\\}*}',
          '          case "$orca_statusline_pct" in',
          '            *\'"used_percentage"\'*)',
          '              orca_statusline_pct=${orca_statusline_pct#*\'"used_percentage"\'}',
          '              orca_statusline_pct=${orca_statusline_pct#*:}',
          '              orca_statusline_pct=${orca_statusline_pct#"${orca_statusline_pct%%[![:space:]]*}"}',
          '              orca_statusline_pct=${orca_statusline_pct%%[!0-9]*}',
          '              ;;',
          '            *) orca_statusline_pct= ;;',
          '          esac',
          '          ;;',
          '      esac',
          '      case "$orca_statusline_window" in',
          '        five_hour) orca_statusline_five=$orca_statusline_pct ;;',
          '        *) orca_statusline_seven=$orca_statusline_pct ;;',
          '      esac',
          '    done',
          '    ;;',
          'esac',
          ...percentGuardLines('orca_statusline_five'),
          ...percentGuardLines('orca_statusline_seven')
        ]
      : []),
    // Why key the account cache on the config dir's own directory name: it is the account id,
    // so a repinned worktree can never render the previous account's label from a stale cache.
    // The key derivation always runs — the intro marker and the reset countdown reuse it even
    // when the account item itself is turned off.
    'orca_statusline_account=',
    'orca_statusline_acct_key=',
    'if [ -n "$CLAUDE_CONFIG_DIR" ]; then',
    '  orca_statusline_acct_key=${CLAUDE_CONFIG_DIR%/}',
    '  orca_statusline_acct_key=${orca_statusline_acct_key%/auth}',
    '  orca_statusline_acct_key=${orca_statusline_acct_key##*/}',
    '  case "$orca_statusline_acct_key" in',
    "    ''|*[!A-Za-z0-9._-]*) orca_statusline_acct_key= ;;",
    '  esac',
    'fi',
    ...(resolved.account ? posixAccountLines() : []),
    // Why announce once per pane: the line is requested ~3x/sec, so a banner on every tick would
    // strobe. Separate stamp from the POST throttle — that one governs the network, not the render.
    'orca_statusline_intro=',
    'orca_statusline_intro_key=${ORCA_PANE_KEY:-$orca_statusline_acct_key}',
    'orca_statusline_intro_key=${orca_statusline_intro_key##*:}',
    'case "$orca_statusline_intro_key" in',
    "  ''|*[!A-Za-z0-9._-]*) orca_statusline_intro_key= ;;",
    'esac',
    'if [ -n "$orca_statusline_intro_key" ]; then',
    '  orca_statusline_intro_stamp="${TMPDIR:-/tmp}/orca-claude-statusline-intro-${orca_statusline_intro_key}"',
    '  if [ ! -f "$orca_statusline_intro_stamp" ]; then',
    "    orca_statusline_intro='Orca Lab'",
    '    : >"$orca_statusline_intro_stamp" 2>/dev/null || :',
    '  fi',
    'fi',
    ...(resolved.context ? posixContextTrendLines() : []),
    ...(resolved.resetCountdown ? posixResetCountdownLines() : []),
    ...(resolved.steward ? posixStewardLines() : []),
    ...(anyBar ? posixGaugeFunctionLines(cells) : []),
    // Why columns are counted and never measured: a bar cell and the `·` separator are multi-byte,
    // and `${#}` counts bytes under dash — measuring would charge 32 phantom columns for three
    // bars and drop quota that actually fits. Every part's width is known at build time instead.
    'orca_statusline_append() {',
    '  if [ -z "$1" ]; then return 0; fi',
    '  if [ -n "$orca_statusline_line" ]; then',
    '    orca_statusline_line="$orca_statusline_line · "',
    '    orca_statusline_width=$(( orca_statusline_width + 3 ))',
    '  fi',
    '  orca_statusline_line="$orca_statusline_line$1"',
    '  orca_statusline_width=$(( orca_statusline_width + $2 ))',
    '}',
    // Why a sticky "full" flag rather than skipping: admitting a shorter field behind one that did
    // not fit inverts the priority order the ladder exists to express.
    ...posixTrySoftLines(),
    'orca_statusline_try() {',
    '  if [ -n "$orca_statusline_full" ] || [ -z "$1" ]; then return 0; fi',
    '  orca_statusline_next=$(( orca_statusline_width + $3 ))',
    '  if [ -n "$orca_statusline_line" ]; then',
    '    orca_statusline_next=$(( orca_statusline_next + 3 ))',
    '  fi',
    '  if [ "$orca_statusline_next" -gt "$orca_statusline_budget" ]; then',
    '    orca_statusline_full=1',
    '    return 0',
    '  fi',
    '  orca_statusline_append "$2" "$3"',
    '}',
    ...(resolved.context
      ? [
          'orca_statusline_gauge "$orca_statusline_context"',
          'orca_statusline_ctx_bar=$orca_statusline_gauge_out'
        ]
      : []),
    ...(resolved.fiveHourQuota
      ? [
          'orca_statusline_gauge "$orca_statusline_five"',
          'orca_statusline_five_bar=$orca_statusline_gauge_out'
        ]
      : []),
    ...(resolved.sevenDayQuota
      ? [
          'orca_statusline_gauge "$orca_statusline_seven"',
          'orca_statusline_seven_bar=$orca_statusline_gauge_out'
        ]
      : []),
    'orca_statusline_line=',
    'orca_statusline_width=0',
    'orca_statusline_full=',
    // Why identity fields (project, model, context) always append: all are short and bounded, so
    // dropping them buys almost no width while costing the things the line exists to say — and
    // the project never falling is the point: in a narrow pane it was the first thing the old
    // cascade hid, and it is what the user most misses. Budgeted fields fall in configured
    // order: by default the account truncates before it disappears, then the session quota,
    // then the weekly one, then the cost, then the countdown.
    'orca_statusline_append "$orca_statusline_intro" "${#orca_statusline_intro}"',
    ...resolvedOrder.flatMap((key) => (resolved[key] ? composeBlocks[key] : [])),
    'if [ -n "$orca_statusline_line" ]; then',
    '  printf \'%s\\n\' "$orca_statusline_line"',
    'fi',
    ...posixPostLines(),
    ''
  ].join('\n')
}
