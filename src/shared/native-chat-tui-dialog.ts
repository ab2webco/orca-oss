import {
  pushTuiRow,
  readTuiPanelFromScreen,
  screenTextFromSerialized,
  SELECTED,
  tuiRowText,
  type ChatTuiDialogKind,
  type ChatTuiPanel,
  type ChatTuiPanelKind,
  type TuiLine
} from './native-chat-tui-panel'
import { readTuiLogin, readTuiSignedOut } from './native-chat-tui-login'
import { readTuiFirstRun } from './native-chat-tui-first-run'
import { readTuiMenu } from './native-chat-tui-menu'

const DIALOG_HINT = /^enter to confirm · esc to \w+/i
const DIALOG_RULE = /^─{8,}$/
const DIALOGS: readonly (readonly [RegExp, ChatTuiDialogKind])[] = [
  [/^Accessing workspace:/, 'trustDialog'],
  [/^New MCP servers? found/, 'mcpjsonDialog'],
  [/^Allow external CLAUDE\.md file imports\?/, 'importsDialog'],
  [/^WARNING: Claude Code running in Bypass Permissions mode/, 'bypassDialog'],
  // Asked when ANTHROPIC_API_KEY is set and its answer is not saved yet (2.1.348).
  [/^Detected a custom API key in your environment/, 'apiKeyDialog']
]

export function isTuiDialogKind(kind: ChatTuiPanelKind): kind is ChatTuiDialogKind {
  return (
    kind === 'codexHooksDialog' ||
    kind === 'themeDialog' ||
    DIALOGS.some(([, dialog]) => dialog === kind)
  )
}

/** A Claude Code overlay, first-run screen or other menu on the pane's screen, or null when none waits on a key. */
export function readTuiScreen(screen: string | null | undefined): ChatTuiPanel | null {
  return (
    readTuiPanelFromScreen(screen) ??
    readTuiLogin(screen) ??
    (screen ? readDialog(screenTextFromSerialized(screen).split('\n')) : null) ??
    (screen ? readCodexHooksDialog(screenTextFromSerialized(screen).split('\n')) : null) ??
    readTuiFirstRun(screen) ??
    readTuiSignedOut(screen) ??
    // Last: every screen the readers above know keeps its own card.
    readTuiMenu(screen)
  )
}

// A first-run dialog: a rule, its title and text, then its choices above `enter to confirm`.
function readDialog(lines: string[]): ChatTuiPanel | null {
  const rows = lines.map((line) => line.trimEnd())
  const hint = rows.findLastIndex((line) => DIALOG_HINT.test(line.trim()))
  const rule = rows.findLastIndex((line, index) => index < hint && DIALOG_RULE.test(line.trim()))
  if (hint === -1 || rule === -1) {
    return null
  }
  const content: TuiLine[] = rows.slice(rule + 1, hint).map((text) => ({
    text: text.trim(),
    indent: text.length - text.trimStart().length,
    fills: false
  }))
  const titleIndex = content.findIndex((line) => line.text !== '')
  const title = content[titleIndex]?.text ?? ''
  const kind = DIALOGS.find(([pattern]) => pattern.test(title))?.[1]
  const selected = content.findLastIndex((line) => SELECTED.test(line.text))
  if (!kind || selected === -1) {
    return null
  }
  // Unselected choices sit where the selected one's text starts, past its `❯ `.
  const choiceIndent = content[selected].indent + 2
  const isChoice = (line: TuiLine): boolean =>
    line.text !== '' && (SELECTED.test(line.text) || line.indent === choiceIndent)
  let first = selected
  while (first > titleIndex + 1 && isChoice(content[first - 1])) {
    first -= 1
  }
  let last = selected
  while (last + 1 < content.length && isChoice(content[last + 1])) {
    last += 1
  }
  const panel: ChatTuiPanel = {
    kind,
    title,
    subtitle: null,
    search: null,
    rows: [],
    fields: [],
    body: [],
    moreAbove: 0,
    moreBelow: 0,
    empty: null,
    back: false
  }
  let previous: TuiLine | null = null
  for (const line of content.slice(titleIndex + 1, first)) {
    // A wrapped sentence continues at the same indent; a blank line or a new indent starts another.
    if (line.text !== '' && previous && previous.text !== '' && previous.indent === line.indent) {
      panel.body[panel.body.length - 1] += ` ${line.text}`
    } else if (line.text !== '') {
      panel.body.push(line.text)
    }
    previous = line
  }
  for (const line of content.slice(first, last + 1)) {
    const { text, selected: isSelected } = tuiRowText(line)
    pushTuiRow(panel, {
      label: text,
      detail: null,
      status: null,
      heading: null,
      selected: isSelected
    })
  }
  return panel
}

const CODEX_HOOKS_TITLE = 'Hooks need review'
const CODEX_DIALOG_HINT = /^(?:enter confirm · esc skip|press enter to confirm)/i
// A numbered choice, with Codex's `›` on the selected one.
const CODEX_CHOICE = /^(›\s*)?\d+\.\s+(\S.*)$/

// Codex's hooks review: its title, a few lines of text, then numbered choices above its key hint.
function readCodexHooksDialog(lines: string[]): ChatTuiPanel | null {
  const rows = lines.map((line) => line.trim())
  const hint = rows.findLastIndex((line) => CODEX_DIALOG_HINT.test(line))
  const title = rows.findLastIndex((line, index) => index < hint && line === CODEX_HOOKS_TITLE)
  if (hint === -1 || title === -1) {
    return null
  }
  const panel: ChatTuiPanel = {
    kind: 'codexHooksDialog',
    title: CODEX_HOOKS_TITLE,
    subtitle: null,
    search: null,
    rows: [],
    fields: [],
    body: [],
    moreAbove: 0,
    moreBelow: 0,
    empty: null,
    back: false
  }
  for (const line of rows.slice(title + 1, hint)) {
    const choice = CODEX_CHOICE.exec(line)
    if (choice) {
      pushTuiRow(panel, {
        label: choice[2],
        detail: null,
        status: null,
        heading: null,
        selected: choice[1] !== undefined
      })
    } else if (line !== '' && panel.rows.length === 0) {
      panel.body.push(line)
    }
  }
  return panel.rows.some((row) => row.selected) ? panel : null
}
