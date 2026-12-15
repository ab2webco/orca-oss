import { readTuiLoginLines } from './native-chat-tui-login'
import { pushTuiChoiceRows, readTuiChoiceRange } from './native-chat-tui-menu'
import { screenTextFromSerialized, type ChatTuiPanel, type TuiLine } from './native-chat-tui-panel'

const THEME_TITLE = 'Choose the text style that looks best with your terminal'
const CONTINUE_HINT = /^↑\/↓ to navigate · enter to continue\b/
// The first line of each sign-in step, below the welcome art (2.1.348).
const LOGIN_START = [
  /^Claude Code can be used with your Claude subscription/,
  /^Browser didn't open\?/
]
const LOGIN_HINT = /^esc to (?:go back|cancel)$/

function emptyPanel(kind: ChatTuiPanel['kind'], title: string): ChatTuiPanel {
  return {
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
}

function readTheme(lines: TuiLine[]): ChatTuiPanel | null {
  const hint = lines.findLastIndex((line) => CONTINUE_HINT.test(line.text))
  const title = lines.findLastIndex((line, index) => index < hint && line.text === THEME_TITLE)
  if (hint === -1 || title === -1) {
    return null
  }
  const content = lines.slice(title + 1, hint)
  const range = readTuiChoiceRange(content, 0)
  if (!range) {
    return null
  }
  const panel = emptyPanel('themeDialog', THEME_TITLE)
  panel.body = content
    .slice(0, range.first)
    .map((line) => line.text)
    .filter((text) => text !== '')
  pushTuiChoiceRows(panel, content, range)
  return panel
}

function readLogin(lines: TuiLine[]): ChatTuiPanel | null {
  const start = lines.findIndex((line) => LOGIN_START.some((pattern) => pattern.test(line.text)))
  if (start === -1) {
    return null
  }
  const hint = lines.findIndex((line, index) => index > start && LOGIN_HINT.test(line.text))
  const end = hint === -1 ? lines.length : hint
  const panel = emptyPanel('login', 'Login')
  panel.back = hint !== -1 && /go back/.test(lines[hint].text)
  readTuiLoginLines(
    panel,
    lines.slice(start, end).filter((line) => line.text !== '')
  )
  // Why: a sign-in step shows methods or a link; text alone is some other first-run screen.
  return panel.rows.length > 0 || panel.url ? panel : null
}

/**
 * Claude Code's first-run screens (2.1.348), drawn before any prompt and under no overlay rule:
 * the theme picker, then the sign-in methods and the sign-in link with its code field. A pane on
 * an account that never ran Claude Code waited on them unseen in the chat view (ORCA-1708).
 */
export function readTuiFirstRun(screen: string | null | undefined): ChatTuiPanel | null {
  if (!screen) {
    return null
  }
  const lines = screenTextFromSerialized(screen)
    .split('\n')
    .map((line) => line.trimEnd())
    .map((text) => ({
      text: text.trim(),
      indent: text.length - text.trimStart().length,
      fills: false
    }))
  return readTheme(lines) ?? readLogin(lines)
}
