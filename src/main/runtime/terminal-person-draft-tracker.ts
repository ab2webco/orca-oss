/**
 * Tracks, per PTY, whether a person's keystrokes left unsent text at the
 * agent's prompt (ORCA-1162). Automatic writes that press Enter, such as the
 * mail pointer, must wait while it does, or they submit the person's draft.
 *
 * Only keystrokes prove a draft is gone: Enter submits it and Ctrl+C clears it.
 * Backspace counts down only while the cursor never left the end of the line.
 * Any key that can put text in the prompt without typing it (Tab accepting a
 * suggestion, Up recalling history, a yank) makes the draft uncertain, and an
 * uncertain draft holds until the next Enter or Ctrl+C. Holding too long only
 * delays the pointer; releasing too early types over the person's text.
 */

type DraftState = {
  chars: number
  uncertain: boolean
  cursorMoved: boolean
  inPaste: boolean
  pending: string
  clears: number
  editSeq: number
}

const ESC = '\x1b'
const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'
// Ctrl+P/N walk history, Ctrl+R searches it, Ctrl+V pastes an image, Ctrl+Y yanks,
// Ctrl+G opens an editor: each can fill the prompt with text nobody typed here.
const CONTENT_CONTROLS = new Set(['\t', '\x07', '\x0e', '\x10', '\x12', '\x16', '\x19'])
// Ctrl+A/B/E/F move the cursor; Ctrl+K/U/W delete an unknown amount.
const CURSOR_OR_KILL_CONTROLS = new Set(['\x01', '\x02', '\x05', '\x06', '\x0b', '\x15', '\x17'])

export class TerminalPersonDraftTracker {
  private states = new Map<string, DraftState>()

  hasDraft(ptyId: string | null | undefined): boolean {
    const state = ptyId ? this.states.get(ptyId) : undefined
    return state ? state.inPaste || state.uncertain || state.chars > 0 : false
  }

  /** Bumps on each chunk that edited or submitted the prompt, so a caller can tell a person typed since it looked. */
  editSeq(ptyId: string | null | undefined): number {
    return (ptyId && this.states.get(ptyId)?.editSeq) || 0
  }

  /** Feeds one chunk of a person's input. Returns true when a held draft just cleared. */
  observe(ptyId: string, data: string): boolean {
    const state = this.states.get(ptyId) ?? {
      chars: 0,
      uncertain: false,
      cursorMoved: false,
      inPaste: false,
      pending: '',
      clears: 0,
      editSeq: 0
    }
    this.states.set(ptyId, state)
    const before = this.hasDraft(ptyId)
    const fingerprint = draftFingerprint(state)
    const input = state.pending + data
    state.pending = ''
    let index = 0
    while (index < input.length) {
      if (state.inPaste) {
        const end = input.indexOf(PASTE_END, index)
        if (end === -1) {
          state.chars += input.length - index
          break
        }
        state.chars += end - index
        state.inPaste = false
        index = end + PASTE_END.length
        continue
      }
      if (input[index] === ESC) {
        const length = escapeSequenceLength(input, index)
        if (length === null) {
          // Why: a sequence split across chunks must not read as a lone Escape plus text.
          state.pending = input.slice(index)
          break
        }
        applyEscapeSequence(state, input.slice(index, index + length))
        index += length
        continue
      }
      const char = String.fromCodePoint(input.codePointAt(index)!)
      applyKey(state, char)
      index += char.length
    }
    if (draftFingerprint(state) !== fingerprint) {
      state.editSeq += 1
    }
    return before && !this.hasDraft(ptyId)
  }

  forget(ptyId: string): void {
    this.states.delete(ptyId)
  }
}

function draftFingerprint(state: DraftState): string {
  return `${state.chars}|${state.uncertain}|${state.cursorMoved}|${state.inPaste}|${state.clears}`
}

function clearDraft(state: DraftState): void {
  state.clears += 1
  state.chars = 0
  state.uncertain = false
  state.cursorMoved = false
}

function addText(state: DraftState, count: number): void {
  state.chars += count
}

function moveCursor(state: DraftState): void {
  if (state.chars > 0 || state.uncertain) {
    state.cursorMoved = true
  }
}

function deleteBack(state: DraftState): void {
  if (state.cursorMoved || state.uncertain) {
    return
  }
  state.chars = Math.max(0, state.chars - 1)
}

function applyKey(state: DraftState, char: string): void {
  if (char === '\r') {
    clearDraft(state)
  } else if (char === '\x03') {
    clearDraft(state)
  } else if (char === '\x7f' || char === '\b') {
    deleteBack(state)
  } else if (char === '\n') {
    addText(state, 1)
  } else if (CONTENT_CONTROLS.has(char)) {
    state.uncertain = true
  } else if (CURSOR_OR_KILL_CONTROLS.has(char)) {
    moveCursor(state)
  } else if (char >= ' ') {
    addText(state, 1)
  }
}

/** Length of the escape sequence at `start`, or null when the chunk ends inside it. */
function escapeSequenceLength(input: string, start: number): number | null {
  const next = input[start + 1]
  if (next === undefined) {
    // Why: a lone Escape arrives as its own chunk; treat it as complete, not split.
    return 1
  }
  if (next === '[') {
    for (let index = start + 2; index < input.length; index += 1) {
      const code = input.charCodeAt(index)
      if (code >= 0x40 && code <= 0x7e) {
        // Why: an X10 mouse report carries three raw bytes after `CSI M`.
        if (input[index] === 'M' && index === start + 2) {
          return index + 4 - start <= input.length ? index + 4 - start : null
        }
        return index + 1 - start
      }
    }
    return null
  }
  if (next === ']' || next === 'P' || next === '_' || next === '^') {
    // Terminal replies (OSC colour, DCS, APC) end at BEL or ST.
    for (let index = start + 2; index < input.length; index += 1) {
      if (input[index] === '\x07') {
        return index + 1 - start
      }
      if (input[index] === ESC && input[index + 1] === '\\') {
        return index + 2 - start
      }
    }
    return null
  }
  if (next === 'O') {
    return input[start + 2] === undefined ? null : 3
  }
  return 2
}

function applyEscapeSequence(state: DraftState, sequence: string): void {
  if (sequence === PASTE_START) {
    state.inPaste = true
    return
  }
  if (sequence === PASTE_END || sequence.length === 1) {
    return
  }
  if (sequence.length === 2) {
    // Alt+Enter is a newline in the prompt; Alt+Backspace, Alt+B/F and the rest edit by word.
    if (sequence[1] === '\r') {
      addText(state, 1)
    } else {
      moveCursor(state)
    }
    return
  }
  const final = sequence.at(-1)
  if (sequence[1] === 'O') {
    applyCursorKey(state, sequence[2])
    return
  }
  if (sequence[1] !== '[') {
    return
  }
  const params = sequence.slice(2, -1)
  if (final === 'u') {
    applyKittyKey(state, params)
    return
  }
  if (/^[\d;]*$/.test(params)) {
    if (final === '~') {
      // Home, Delete and End: 1, 3, 4, 7 and 8, with or without modifiers.
      if (/^[13478](;|$)/.test(params)) {
        moveCursor(state)
      }
      return
    }
    applyCursorKey(state, final)
  }
}

function applyCursorKey(state: DraftState, final: string | undefined): void {
  if (final === 'A' || final === 'B') {
    state.uncertain = true
  } else if (final === 'C' || final === 'D' || final === 'H' || final === 'F') {
    moveCursor(state)
  }
}

/** Kitty keyboard protocol: `CSI codepoint ; modifiers u`. */
function applyKittyKey(state: DraftState, params: string): void {
  if (!/^\d+(;\d+)?$/.test(params)) {
    return
  }
  const [codepointText, modifierText] = params.split(';')
  const codepoint = Number(codepointText)
  const modifiers = modifierText ? Number(modifierText) - 1 : 0
  const ctrl = (modifiers & 4) !== 0
  if (codepoint === 13) {
    if (modifiers === 0) {
      clearDraft(state)
    } else {
      addText(state, 1)
    }
  } else if (ctrl && codepoint >= 97 && codepoint <= 122) {
    applyKey(state, String.fromCharCode(codepoint & 0x1f))
  } else if (codepoint === 127 || codepoint === 8) {
    if (modifiers === 0) {
      deleteBack(state)
    } else {
      moveCursor(state)
    }
  } else if (codepoint === 9) {
    state.uncertain = true
  } else if (codepoint >= 32 && codepoint < 57344 && (modifiers & ~1) === 0) {
    addText(state, 1)
  }
}
