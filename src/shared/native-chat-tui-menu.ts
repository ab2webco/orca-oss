import {
  pushTuiRow,
  screenTextFromSerialized,
  SELECTED,
  type ChatTuiPanel,
  type TuiLine
} from './native-chat-tui-panel'

// The overlay rule of a signed-in pane (▔) or of a dialog drawn over the prompt (─).
const RULE = /^(?:▔{8,}|─{8,})$/
// Claude's own key hints are lowercase; a tool permission prompt says `Esc to cancel` and keeps its card.
const KEY_HINT = /(?:^|·\s*)(?:↑\/↓|←\/→|↑|↓|enter|esc|space|tab|ctrl\+\w|shift\+\w|\S)\s+to\s/
// `esc to interrupt` is a running turn's status line, not a menu waiting on a key.
const ESC_HINT = /(?:^|·\s*)esc to (?!interrupt\b)\w/
const CHECKED = /^✔\s+/
const MORE = /^([↑↓])\s+(\d+)\s+more\b/
const COLUMNS = /\s{2,}/
const MAX_BODY_LINES = 8

function toLines(screen: string): TuiLine[] {
  return screenTextFromSerialized(screen)
    .split('\n')
    .map((line) => line.trimEnd())
    .map((text) => ({
      text: text.trim(),
      indent: text.length - text.trimStart().length,
      fills: false
    }))
}

// Where a row's label starts: past the `❯ ` of the selected row and the `✔ ` of the current one.
function labelColumn(line: TuiLine): number {
  const afterCursor = SELECTED.exec(line.text)?.[0].length ?? 0
  const rest = line.text.slice(afterCursor)
  return line.indent + afterCursor + (CHECKED.exec(rest)?.[0].length ?? 0)
}

function rowLabel(line: TuiLine): { label: string; detail: string | null } {
  const text = line.text.replace(SELECTED, '').replace(CHECKED, '')
  const [label, ...columns] = text.split(COLUMNS)
  return { label, detail: columns.length > 0 ? columns.join(' · ') : null }
}

/**
 * The choices around the selected `❯` row: the unbroken run of lines whose label starts in the
 * selected one's column. Returns their index range in `content`, or null when nothing is selected.
 */
export function readTuiChoiceRange(
  content: readonly TuiLine[],
  from: number
): { first: number; last: number } | null {
  let selected = -1
  for (let index = from; index < content.length; index += 1) {
    if (SELECTED.test(content[index].text)) {
      selected = index
    }
  }
  if (selected === -1) {
    return null
  }
  const column = labelColumn(content[selected])
  const isChoice = (line: TuiLine | undefined): boolean =>
    line !== undefined && line.text !== '' && !MORE.test(line.text) && labelColumn(line) === column
  let first = selected
  while (first - 1 >= from && isChoice(content[first - 1])) {
    first -= 1
  }
  let last = selected
  while (isChoice(content[last + 1])) {
    last += 1
  }
  return { first, last }
}

export function pushTuiChoiceRows(
  panel: ChatTuiPanel,
  content: readonly TuiLine[],
  range: { first: number; last: number }
): void {
  for (const line of content.slice(range.first, range.last + 1)) {
    pushTuiRow(panel, {
      ...rowLabel(line),
      status: null,
      heading: null,
      selected: SELECTED.test(line.text)
    })
  }
}

/**
 * Any other Claude Code menu that waits on a key (`/model`, `/config`, `/permissions`, `/theme`,
 * `/hooks`, `/rewind`, `/effort` …): its title, its text and the rows it lets the person pick.
 * In the chat view the terminal is hidden, so without this card the pane waited unseen (ORCA-1708).
 */
export function readTuiMenu(screen: string | null | undefined): ChatTuiPanel | null {
  if (!screen) {
    return null
  }
  const lines = toLines(screen)
  while (lines.length > 0 && lines.at(-1)?.text === '') {
    lines.pop()
  }
  let hint = lines.length - 1
  if (hint < 0 || !ESC_HINT.test(lines[hint].text)) {
    return null
  }
  while (hint > 0 && KEY_HINT.test(lines[hint - 1].text)) {
    hint -= 1
  }
  const rule = lines.findLastIndex((line, index) => index < hint && RULE.test(line.text))
  if (rule === -1) {
    return null
  }
  const content = lines.slice(rule + 1, hint)
  const titleIndex = content.findIndex((line) => line.text !== '')
  if (titleIndex === -1) {
    return null
  }
  const hintText = lines
    .slice(hint)
    .map((line) => line.text)
    .join(' ')
  const panel: ChatTuiPanel = {
    kind: 'tuiMenu',
    title: content[titleIndex].text,
    subtitle: null,
    search: null,
    rows: [],
    fields: [],
    body: [],
    moreAbove: 0,
    moreBelow: 0,
    empty: null,
    back: /esc to go back/.test(hintText)
  }
  const range = readTuiChoiceRange(content, titleIndex + 1)
  const bodyEnd = range ? range.first : content.length
  panel.body = content
    .slice(titleIndex + 1, bodyEnd)
    .map((line) => line.text)
    .filter((text) => text !== '')
    .slice(0, MAX_BODY_LINES)
  if (range) {
    pushTuiChoiceRows(panel, content, range)
  }
  for (const line of content) {
    const more = MORE.exec(line.text)
    if (more?.[1] === '↑') {
      panel.moreAbove = Number(more[2])
    } else if (more) {
      panel.moreBelow = Number(more[2])
    }
  }
  return panel
}
