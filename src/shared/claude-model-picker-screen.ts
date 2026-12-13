/** One row of Claude Code's `/model` picker, as drawn on the pane. */
export type ClaudeModelPickerRow = {
  label: string
  /** The `✔` row: the model the session or the account default runs now. */
  current: boolean
  selected: boolean
}

/** Claude Code's `/model` picker read off the screen (2.1.250 through 2.1.346). */
export type ClaudeModelPicker = {
  rows: ClaudeModelPickerRow[]
  /** The selected row's effort as Orca names it (`low`…`max`); null when the picker shows none. */
  effort: string | null
  /** The `s to use this session only` key: without it every pick is saved as the account default. */
  hasSessionOnlyKey: boolean
}

// Ordered as ←/→ steps them, so an index compare tells which arrow moves toward a level.
export const CLAUDE_PICKER_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const TITLE = /^select model$/i
const ROW = /^(❯\s*)?\d{1,2}\.\s+(\S.*)$/
const EFFORT = /^\S\s+(low|medium|high|xhigh|extra high|max)\s+effort\b/i
const HINT = /\bto cancel\b/i

/** The picker drawn lowest on the screen, or null while none is open. */
export function readClaudeModelPicker(
  screenText: string | null | undefined
): ClaudeModelPicker | null {
  if (!screenText) {
    return null
  }
  const lines = screenText.split('\n').map((line) => line.trim())
  // Why the last title: scrollback above can still hold an earlier, closed picker.
  let title = -1
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (TITLE.test(lines[index])) {
      title = index
      break
    }
  }
  if (title === -1) {
    return null
  }
  const picker: ClaudeModelPicker = { rows: [], effort: null, hasSessionOnlyKey: false }
  // Why: a narrow pane (the phone's is 50 columns) wraps the key hint, even mid-phrase.
  let hintLines: string[] = []
  for (const line of lines.slice(title + 1)) {
    const row = ROW.exec(line)
    if (row) {
      hintLines = []
      // Why the split: the label ends at the `✔` or at the column gap before the description.
      const [head] = row[2].split(/\s{2,}/)
      const label = head.replace(/\s*✔\s*$/, '').trim()
      picker.rows.push({ label, current: head.includes('✔'), selected: Boolean(row[1]) })
      continue
    }
    const effort = EFFORT.exec(line)
    if (effort) {
      const level = effort[1].toLowerCase()
      picker.effort = level === 'extra high' ? 'xhigh' : level
      hintLines = []
      continue
    }
    hintLines.push(line)
    const hint = hintLines.join(' ')
    if (HINT.test(hint)) {
      picker.hasSessionOnlyKey = /\bs to use this session only\b/i.test(hint)
      break
    }
  }
  return picker.rows.length > 0 ? picker : null
}

const compact = (text: string): string => text.replace(/\s+/g, '').toLowerCase()

/** The row naming `modelId` or its catalog label; null when the picker does not list it. */
export function findClaudePickerRow(
  picker: ClaudeModelPicker,
  model: { id: string; label: string }
): number | null {
  const names = [compact(model.label), compact(model.id)]
  const exact = picker.rows.findIndex((row) => names.includes(compact(row.label)))
  if (exact !== -1) {
    return exact
  }
  // Why: the default row reads `Default (recommended)` while its id is `default`.
  const prefixed = picker.rows.findIndex((row) =>
    names.some((name) => compact(row.label).startsWith(`${name}(`))
  )
  return prefixed === -1 ? null : prefixed
}
