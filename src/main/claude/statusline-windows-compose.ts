import type {
  ClaudeStatusLineItemKey,
  ClaudeStatusLineItems
} from '../../shared/claude-statusline-items'
import { windowsStewardBlock } from './statusline-steward-lines'
import { STATUSLINE_RESET_MARK_ASCII } from './statusline-usage-gauge'
import { budgetedFieldLines } from './statusline-windows-fields'

type ComposeBlock = (nextLabel: string) => string[]

// Why the field is appended through an always-defined LINE check pair: cmd has no
// conditional-expansion form, so an absent field must leave no stray separator behind.
const appendLines = (valueVar: string): string[] => [
  `if defined ${valueVar} if defined ORCA_STATUSLINE_LINE set "ORCA_STATUSLINE_LINE=!ORCA_STATUSLINE_LINE! | !${valueVar}!"`,
  `if defined ${valueVar} if not defined ORCA_STATUSLINE_LINE set "ORCA_STATUSLINE_LINE=!${valueVar}!"`
]

/**
 * The cmd composition block of each enabled item, emitted in the configured order. Split out of
 * the script generator (ORCA-1692), which the line cap would not hold with one more item.
 * Identity fields append unconditionally; budgeted fields fall in configured order when columns
 * run out: by default the account first, then session quota, weekly quota, cost, countdown.
 */
export function windowsComposeBlocks(
  resolved: ClaudeStatusLineItems
): Map<ClaudeStatusLineItemKey, ComposeBlock> {
  const composeBlocks = new Map<ClaudeStatusLineItemKey, ComposeBlock>()
  if (resolved.project) {
    composeBlocks.set('project', () => appendLines('ORCA_STATUSLINE_PROJECT'))
  }
  if (resolved.model) {
    composeBlocks.set('model', () => appendLines('ORCA_STATUSLINE_MODEL'))
  }
  if (resolved.context) {
    composeBlocks.set('context', () => appendLines('ORCA_STATUSLINE_CTX_FIELD'))
  }
  if (resolved.account) {
    composeBlocks.set('account', (nextLabel) =>
      budgetedFieldLines('ORCA_STATUSLINE_ACCOUNT', '@!ORCA_STATUSLINE_ACCOUNT!', nextLabel)
    )
  }
  if (resolved.fiveHourQuota) {
    composeBlocks.set('fiveHourQuota', (nextLabel) =>
      budgetedFieldLines(
        'ORCA_STATUSLINE_FIVE',
        '5h !ORCA_STATUSLINE_FIVE_BAR! !ORCA_STATUSLINE_FIVE!%%',
        nextLabel
      )
    )
  }
  if (resolved.sevenDayQuota) {
    composeBlocks.set('sevenDayQuota', (nextLabel) =>
      budgetedFieldLines(
        'ORCA_STATUSLINE_SEVEN',
        '7d !ORCA_STATUSLINE_SEVEN_BAR! !ORCA_STATUSLINE_SEVEN!%%',
        nextLabel
      )
    )
  }
  if (resolved.cost) {
    composeBlocks.set('cost', (nextLabel) =>
      budgetedFieldLines('ORCA_STATUSLINE_COST', '!ORCA_STATUSLINE_COST!', nextLabel)
    )
  }
  if (resolved.resetCountdown) {
    composeBlocks.set('resetCountdown', (nextLabel) =>
      budgetedFieldLines(
        'ORCA_STATUSLINE_RESET',
        `${STATUSLINE_RESET_MARK_ASCII} !ORCA_STATUSLINE_RESET!`,
        nextLabel
      )
    )
  }
  if (resolved.steward) {
    composeBlocks.set('steward', windowsStewardBlock)
  }
  return composeBlocks
}
