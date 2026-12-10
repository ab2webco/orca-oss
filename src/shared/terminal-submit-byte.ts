/**
 * Which submit byte a terminal write carries, if any (ORCA-1663): the bytes an
 * agent's composer can read as Enter. Text inside a bracketed paste is the
 * paste's own newlines, not a submit.
 */
export type TerminalSubmitByteForm = 'cr' | 'lf' | 'csi-u-enter' | 'ss3-enter'

/** Where a write that carries a submit byte came from; the log keeps this, never the text. */
export type TerminalSubmitWriteSource =
  | 'keystroke'
  | 'ime-native-text'
  | 'ime-composition'
  | 'shortcut'
  | 'remote-client'
  | 'preview'
  | 'mail-pointer'
  | 'terminal-send'
  | 'agent-prompt'
  | 'startup-command'

/** Renderer-side sources a `pty:noteInputSource` may name for its next write. */
export const RENDERER_SUBMIT_SOURCES: ReadonlySet<TerminalSubmitWriteSource> = new Set([
  'ime-native-text',
  'ime-composition',
  'shortcut'
])

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'
const CSI_U_ENTER_PREFIX = '\x1b[13'

export function submitByteFormOf(data: string): TerminalSubmitByteForm | null {
  // Why first: most keystrokes carry none of these, and this runs on every one.
  if (!data.includes('\r') && !data.includes('\n') && !data.includes('\x1b')) {
    return null
  }
  const outside = withoutBracketedPaste(data)
  if (outside.includes('\r')) {
    return 'cr'
  }
  if (hasCsiUEnter(outside)) {
    return 'csi-u-enter'
  }
  if (outside.includes('\x1bOM')) {
    return 'ss3-enter'
  }
  if (outside.includes('\n')) {
    return 'lf'
  }
  return null
}

/** Kitty keyboard protocol Enter: `CSI 13 u`, with any modifiers or event type. */
function hasCsiUEnter(data: string): boolean {
  let index = data.indexOf(CSI_U_ENTER_PREFIX)
  while (index !== -1) {
    const rest = data.slice(index + CSI_U_ENTER_PREFIX.length)
    if (/^(?:;[\d:]*)?u/.test(rest)) {
      return true
    }
    index = data.indexOf(CSI_U_ENTER_PREFIX, index + 1)
  }
  return false
}

function withoutBracketedPaste(data: string): string {
  let out = ''
  let index = 0
  while (index < data.length) {
    const start = data.indexOf(PASTE_START, index)
    if (start === -1) {
      return out + data.slice(index)
    }
    out += data.slice(index, start)
    const end = data.indexOf(PASTE_END, start + PASTE_START.length)
    if (end === -1) {
      return out
    }
    index = end + PASTE_END.length
  }
  return out
}
