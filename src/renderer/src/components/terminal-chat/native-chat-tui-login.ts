import {
  pushTuiRow,
  readTuiOverlay,
  screenTextFromSerialized,
  tuiRowText,
  type ChatTuiPanel,
  type TuiLine
} from './native-chat-tui-panel'

const NUMBERED = /^(\d+)\.\s+(.*)$/
const URL_LINE = /^https?:\/\/\S+$/
const CODE_FIELD = 'Paste code here if prompted'
const SIGNED_OUT = /Not logged in · (?:Please )?run \/login/
const INPUT_RULE = /^─{8,}$/
// The rows just above the input box: Claude's reply to the last message and its status line.
const ROWS_ABOVE_INPUT = 3

/** Claude Code's /login overlay (2.1.345): the methods, then a sign-in link and a code field. */
export function readTuiLogin(screen: string | null | undefined): ChatTuiPanel | null {
  const overlay = readTuiOverlay(screen)
  if (!overlay || overlay.base.title !== 'Login') {
    return null
  }
  const panel: ChatTuiPanel = { ...overlay.base, kind: 'login' }
  readTuiLoginLines(panel, overlay.rest)
  return panel
}

/** The sign-in methods, link and code field of Claude Code's login, from its /login overlay or its first run. */
export function readTuiLoginLines(panel: ChatTuiPanel, lines: readonly TuiLine[]): void {
  for (const line of lines) {
    const { text, selected } = tuiRowText(line)
    const numbered = NUMBERED.exec(text)
    if (numbered) {
      const [label, ...detail] = numbered[2].split(' · ')
      pushTuiRow(panel, {
        label,
        detail: detail.join(' · ') || null,
        status: null,
        heading: null,
        selected
      })
    } else if (URL_LINE.test(text)) {
      panel.url = text
    } else if (text === CODE_FIELD) {
      panel.input = text
    } else if (!text.startsWith('>') && !text.startsWith('Hold Shift') && text !== 'copy') {
      panel.body.push(text.replace(/\s*\(c to copy\)$/, ''))
    }
  }
}

/** The pane answered its last message with `Not logged in`, and nothing has signed it in since. */
export function readTuiSignedOut(screen: string | null | undefined): ChatTuiPanel | null {
  if (!screen) {
    return null
  }
  const lines = screenTextFromSerialized(screen)
    .split('\n')
    .map((line) => line.trim())
  // The input box's top rule: the second rule from the bottom.
  const rules = lines.flatMap((line, index) => (INPUT_RULE.test(line) ? [index] : []))
  const inputTop = rules.at(-2)
  if (inputTop === undefined) {
    return null
  }
  const above = lines.slice(0, inputTop).filter((line) => line !== '')
  if (!above.slice(-ROWS_ABOVE_INPUT).some((line) => SIGNED_OUT.test(line))) {
    return null
  }
  return {
    kind: 'signedOut',
    // The notice draws its own translated text.
    title: '',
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
