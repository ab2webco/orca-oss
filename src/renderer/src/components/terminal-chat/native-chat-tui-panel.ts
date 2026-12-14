import { stripScrollbackAnsi } from './native-chat-scrape-fallback'

export const ARROW_DOWN = '\u001b[B'
export const ARROW_UP = '\u001b[A'
export const ENTER = '\r'
export const ESC = '\u001b'
const BACKSPACE = '\u007f'

export type ChatTuiPanelKind =
  | 'resume'
  | 'mcpServers'
  | 'mcpServer'
  | 'mcpTools'
  | 'mcpTool'
  | 'login'
  | 'signedOut'
  | ChatTuiDialogKind
/** Claude Code's first-run dialogs (2.1.345): asked once, before the first prompt. */
type ClaudeTuiDialogKind = 'trustDialog' | 'mcpjsonDialog' | 'importsDialog' | 'bypassDialog'
/** Plus Codex's "Hooks need review" (0.177), asked at start for a new or changed hook (ORCA-1734). */
export type ChatTuiDialogKind = ClaudeTuiDialogKind | 'codexHooksDialog'
export type ChatTuiPanelStatus = 'connected' | 'disabled' | 'failed' | 'attention'

export type ChatTuiPanelRow = {
  /** Tells rows with the same text apart (three sessions can share a title). */
  key: string
  label: string
  detail: string | null
  status: ChatTuiPanelStatus | null
  heading: string | null
  selected: boolean
}

/** A Claude Code overlay the chat can show as a panel (ORCA-1687, S2), read off the pane's screen. */
export type ChatTuiPanel = {
  kind: ChatTuiPanelKind
  title: string
  subtitle: string | null
  /** The typed search of /resume; '' while empty, null for views without one. */
  search: string | null
  rows: ChatTuiPanelRow[]
  fields: { label: string; value: string }[]
  body: string[]
  moreAbove: number
  moreBelow: number
  empty: string | null
  /** Esc goes back a level instead of closing. */
  back: boolean
  /** A link the view asks the user to open (the sign-in page). */
  url?: string
  /** The label of a text field the view waits on (the sign-in code). */
  input?: string
}

const CURSOR_FORWARD = new RegExp(`${ESC}\\[(\\d*)C`, 'g')

/** The serializer writes a run of blank cells as a cursor-forward; strip it as spaces, not as nothing. */
export function screenTextFromSerialized(raw: string): string {
  return stripScrollbackAnsi(
    raw.replace(CURSOR_FORWARD, (_match, count: string) => ' '.repeat(Number(count || 1)))
  )
}

const OVERLAY_RULE = /^▔{8,}$/
const OVERLAY_RIGHT_PADDING = 2
// A key hint (`↑/↓ to navigate · enter to view · esc to close`), wrapped over lines on a narrow pane.
const HINT = /(?:^|·\s*)(?:↑\/↓|↑|↓|enter|esc|space|tab|ctrl\+\w|shift\+\w)\s+to\s/i
const MORE = /^([↑↓])\s+(\d+)\s+more/
export const SELECTED = /^❯\s*/
const STATUS_ROW = /^([✔✓✘✗×◯○△⚠])\s+(\S+)(?:\s{2,}(.+))?$/
const FIELD = /^([A-Z][A-Za-z ]*):\s+(\S.*)$/
// The second line of a /resume entry: `25 minutes ago · HEAD · 355.9KB`.
const SESSION_META = /\bago\b|·\s*\d+(?:\.\d+)?\s?[KMG]?B$/

// `fills` marks a line that reaches the pane's last column, so the next one continues a word.
export type TuiLine = { text: string; indent: number; fills: boolean }

export function readTuiPanelFromScreen(screen: string | null | undefined): ChatTuiPanel | null {
  const overlay = readTuiOverlay(screen)
  if (!overlay) {
    return null
  }
  const { base, rest } = overlay
  const title = base.title
  if (title === 'Resume session') {
    return readResume(base, rest)
  }
  if (title === 'MCP servers') {
    return readServers(base, rest)
  }
  if (rest[0]?.text === 'MCP server') {
    return readServer(base, rest.slice(1))
  }
  if (title.startsWith('Tools for ')) {
    return readTools(base, rest)
  }
  if (rest.some((line) => line.text.startsWith('Full name:'))) {
    return readTool(base, rest)
  }
  return null
}

/** Any overlay under Claude's `▔` rule: an empty panel with its title, and the lines below it. */
export function readTuiOverlay(
  screen: string | null | undefined
): { base: ChatTuiPanel; rest: TuiLine[] } | null {
  if (!screen) {
    return null
  }
  const lines = screenTextFromSerialized(screen).split('\n')
  let rule = -1
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (OVERLAY_RULE.test(lines[index].trim())) {
      rule = index
      break
    }
  }
  if (rule < 0) {
    return null
  }
  // The rule spans the whole pane; the overlay's text stops two columns short of it (2.1.345).
  const width = lines[rule].trimEnd().length - OVERLAY_RIGHT_PADDING
  const content: TuiLine[] = lines
    .slice(rule + 1)
    .map((line) => line.trimEnd())
    .map((text) => ({
      text: text.trim(),
      indent: text.length - text.trimStart().length,
      fills: text.length >= width
    }))
  while (content.length > 0 && content.at(-1)?.text === '') {
    content.pop()
  }
  const hint: string[] = []
  while (content.length > 0 && HINT.test(content.at(-1)?.text ?? '')) {
    hint.unshift(content.pop()?.text ?? '')
  }
  const nonEmpty = content.filter((line) => line.text !== '')
  const title = nonEmpty[0]?.text
  if (!title) {
    return null
  }
  const base: ChatTuiPanel = {
    kind: 'resume',
    title,
    subtitle: null,
    search: null,
    rows: [],
    fields: [],
    body: [],
    moreAbove: 0,
    moreBelow: 0,
    empty: null,
    back: /esc to go back/i.test(hint.join(' '))
  }
  return { base, rest: nonEmpty.slice(1) }
}

export function tuiRowText(line: TuiLine): { text: string; selected: boolean } {
  return { text: line.text.replace(SELECTED, ''), selected: SELECTED.test(line.text) }
}

function readMore(panel: ChatTuiPanel, text: string): boolean {
  const more = MORE.exec(text)
  if (!more) {
    return false
  }
  if (more[1] === '↑') {
    panel.moreAbove = Number(more[2])
  } else {
    panel.moreBelow = Number(more[2])
  }
  return true
}

export function pushTuiRow(panel: ChatTuiPanel, row: Omit<ChatTuiPanelRow, 'key'>): void {
  const base = `${row.label}\u0000${row.detail ?? ''}`
  const seen = panel.rows.filter((existing) => existing.key.startsWith(`${base}\u0000`)).length
  panel.rows.push({ ...row, key: `${base}\u0000${seen}` })
}

function readResume(panel: ChatTuiPanel, rest: TuiLine[]): ChatTuiPanel {
  panel.kind = 'resume'
  let heading: string | null = null
  for (let index = 0; index < rest.length; index += 1) {
    const { text, selected } = tuiRowText(rest[index])
    if (text.startsWith('⌕')) {
      const value = text.slice(1).trim()
      panel.search = value === 'type to search' ? '' : value
      continue
    }
    if (text.startsWith('No sessions match')) {
      panel.empty = text
      continue
    }
    if (readMore(panel, text)) {
      continue
    }
    const next = rest[index + 1]?.text ?? ''
    if (SESSION_META.test(next) && !SELECTED.test(next)) {
      pushTuiRow(panel, { label: text, detail: next, status: null, heading, selected })
      index += 1
      continue
    }
    heading = text
  }
  return panel
}

function statusOf(glyph: string): ChatTuiPanelStatus {
  if (glyph === '✔' || glyph === '✓') {
    return 'connected'
  }
  if (glyph === '◯' || glyph === '○') {
    return 'disabled'
  }
  if (glyph === '✘' || glyph === '✗' || glyph === '×') {
    return 'failed'
  }
  return 'attention'
}

function readServers(panel: ChatTuiPanel, rest: TuiLine[]): ChatTuiPanel {
  panel.kind = 'mcpServers'
  let heading: string | null = null
  for (const line of rest) {
    const { text, selected } = tuiRowText(line)
    const server = STATUS_ROW.exec(text)
    if (server) {
      pushTuiRow(panel, {
        label: server[2],
        detail: server[3]?.trim() || null,
        status: statusOf(server[1]),
        heading,
        selected
      })
    } else if (/^\d+ servers?$/.test(text)) {
      panel.subtitle = text
    } else if (!text.startsWith('Learn more') && !readMore(panel, text)) {
      heading = text.replace(/\s*\(.*$/, '')
    }
  }
  return panel
}

function readServer(panel: ChatTuiPanel, rest: TuiLine[]): ChatTuiPanel {
  panel.kind = 'mcpServer'
  panel.subtitle = 'MCP server'
  const fieldIndent = rest[0]?.indent ?? 2
  let previousFills = false
  for (const line of rest) {
    const { text, selected } = tuiRowText(line)
    const field = line.indent === fieldIndent && !selected ? FIELD.exec(text) : null
    const last = panel.fields.at(-1)
    if (field) {
      panel.fields.push({ label: field[1], value: field[2].trim() })
    } else if (last && panel.rows.length === 0 && line.indent > fieldIndent + 4) {
      // A value too long for the pane wraps under its own column: at a space when it has one,
      // mid-word only when the line ran to the pane's edge.
      last.value += previousFills ? text : ` ${text}`
    } else {
      pushTuiRow(panel, { label: text, detail: null, status: null, heading: null, selected })
    }
    previousFills = line.fills
  }
  return panel
}

function readTools(panel: ChatTuiPanel, rest: TuiLine[]): ChatTuiPanel {
  panel.kind = 'mcpTools'
  for (const [index, line] of rest.entries()) {
    const { text, selected } = tuiRowText(line)
    if (index === 0 && /^\d+ tools?$/.test(text)) {
      panel.subtitle = text
    } else if (!readMore(panel, text)) {
      pushTuiRow(panel, { label: text, detail: null, status: null, heading: null, selected })
    }
  }
  return panel
}

function readTool(panel: ChatTuiPanel, rest: TuiLine[]): ChatTuiPanel {
  panel.kind = 'mcpTool'
  panel.subtitle = rest[0]?.text ?? null
  const bodyIndent = rest[0]?.indent ?? 2
  for (const line of rest.slice(1)) {
    const field = line.text.startsWith('Full name:') ? FIELD.exec(line.text) : null
    if (field) {
      panel.fields.push({ label: field[1], value: field[2].trim() })
    } else {
      panel.body.push(' '.repeat(Math.max(0, line.indent - bodyIndent)) + line.text)
    }
  }
  return panel
}

/** The keys that turn the search text `previous` into `next`: backspaces, then the new tail. */
export function tuiPanelSearchEdit(previous: string, next: string): string {
  let common = 0
  while (common < previous.length && common < next.length && previous[common] === next[common]) {
    common += 1
  }
  return BACKSPACE.repeat(previous.length - common) + next.slice(common)
}

export type TuiPanelMove = 'done' | 'unreachable' | 'closed'

const MAX_MOVES = 60

/**
 * Presses ↑ or ↓ one row at a time until the row `targetKey` is the selected one, reading the
 * screen after each press: the list skips headings and scrolls, so a row index alone is not enough.
 */
export async function moveTuiPanelSelection(args: {
  targetKey: string
  read: () => ChatTuiPanel | null
  press: (key: string) => void
  settle: () => Promise<void>
}): Promise<TuiPanelMove> {
  let panel = args.read()
  const view = panel ? `${panel.kind}\u0000${panel.title}` : null
  for (let move = 0; move <= MAX_MOVES; move += 1) {
    if (!panel || `${panel.kind}\u0000${panel.title}` !== view) {
      return 'closed'
    }
    const current = panel.rows.findIndex((row) => row.selected)
    const target = panel.rows.findIndex((row) => row.key === args.targetKey)
    if (target === -1) {
      return 'unreachable'
    }
    if (current === target) {
      return 'done'
    }
    const before = panel.rows[current]?.key ?? null
    args.press(current < target ? ARROW_DOWN : ARROW_UP)
    await args.settle()
    panel = args.read()
    if (panel && (panel.rows.find((row) => row.selected)?.key ?? null) === before) {
      return 'unreachable'
    }
  }
  return 'unreachable'
}
