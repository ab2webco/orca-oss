// Claude Code's own words for composer text a dialog is holding back, e.g. its
// 'Autocompact now defaults to 400k tokens' launch notice (2.1.334, ORCA-1504).
const HELD_PROMPT_MARKERS = ['waiting in the prompt:', 'sends when this closes:']
// Why: the dialog's footer ("↑/↓ to choose · Esc to close"); Enter cannot pass it, Esc closes it.
const DIALOG_CLOSE_HINT = 'esc to close'
// Why: the footer is the dialog's last row; one further up is a closed dialog left in the tail.
const FOOTER_MAX_LINES_FROM_END = 3
// Why: the held line renders right above the footer, with a gap row at most.
const HELD_LINE_MAX_ROWS_ABOVE_FOOTER = 2

/** True while a Claude dialog is open over composer text it holds, read from the pane's wait text. */
export function isClaudePromptHeldByDialog(waitText: string): boolean {
  const lines = waitText
    .toLowerCase()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  let footer = -1
  for (let index = lines.length - 1; index >= 0 && footer === -1; index -= 1) {
    if (lines[index].includes(DIALOG_CLOSE_HINT)) {
      footer = index
    }
  }
  if (footer === -1 || lines.length - 1 - footer >= FOOTER_MAX_LINES_FROM_END) {
    return false
  }
  return lines
    .slice(Math.max(0, footer - HELD_LINE_MAX_ROWS_ABOVE_FOOTER), footer)
    .some((line) => HELD_PROMPT_MARKERS.some((marker) => line.includes(marker)))
}
