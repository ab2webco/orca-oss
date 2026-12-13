import { stripScrollbackAnsi } from './native-chat-scrape-fallback'

export type NativeChatPermissionMode = 'ask' | 'acceptEdits' | 'plan' | 'auto' | 'bypass'

export const SHIFT_TAB = '\u001b[Z'

// Why compacted: the screen serializer drops cells between words, so `accept edits on(shift+tab`
// and `plan mode on (shift+tab o cycle)` both occur; matching without spaces survives both.
const MODE_BY_FOOTER: readonly [string, NativeChatPermissionMode][] = [
  ['bypasspermissionson', 'bypass'],
  ['accepteditson', 'acceptEdits'],
  ['planmodeon', 'plan'],
  ['automodeon', 'auto'],
  ['manualmodeon', 'ask']
]

// Why the glyph: the footer row is the only row that starts with it, so the same words in a
// message or in the input box (`❯ turn plan mode on`) never read as the mode.
const FOOTER_GLYPH = /^(?:⏵⏵|⏸)/

/** The permission mode Claude Code's footer shows (measured on 2.1.345), or null when the footer is hidden. */
export function readPermissionModeFromScreen(
  screen: string | null | undefined
): NativeChatPermissionMode | null {
  if (!screen) {
    return null
  }
  const lines = stripScrollbackAnsi(screen).split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (!FOOTER_GLYPH.test(line)) {
      continue
    }
    const compact = line.replace(/\s+/g, '').toLowerCase()
    for (const [needle, mode] of MODE_BY_FOOTER) {
      if (compact.includes(needle)) {
        return mode
      }
    }
  }
  return null
}

export type NativeChatPermissionModeSwitch = 'done' | 'unavailable' | 'unreadable'

const MAX_CYCLE = 6
const SETTLE_TRIES = 8

/**
 * Cycles Shift+Tab until the footer shows `target`. The cycle order differs by account and launch
 * flags, so it reads the footer after each press; one full cycle back to the start means the
 * session cannot enter that mode, and the footer is left where it began.
 */
export async function switchNativeChatPermissionMode(args: {
  target: NativeChatPermissionMode
  read: () => string | null
  press: () => void
  settle: () => Promise<void>
}): Promise<NativeChatPermissionModeSwitch> {
  const start = readPermissionModeFromScreen(args.read())
  if (start === null) {
    return 'unreadable'
  }
  if (start === args.target) {
    return 'done'
  }
  let current: NativeChatPermissionMode = start
  for (let press = 0; press < MAX_CYCLE; press += 1) {
    args.press()
    let next = current
    for (let tries = 0; tries < SETTLE_TRIES; tries += 1) {
      await args.settle()
      const read = readPermissionModeFromScreen(args.read())
      if (read === null) {
        return 'unreadable'
      }
      next = read
      if (next !== current) {
        break
      }
    }
    if (next === args.target) {
      return 'done'
    }
    if (next === start) {
      return 'unavailable'
    }
    current = next
  }
  return 'unavailable'
}
