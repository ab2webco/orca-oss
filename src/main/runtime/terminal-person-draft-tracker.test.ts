import { describe, expect, it } from 'vitest'
import { TerminalPersonDraftTracker } from './terminal-person-draft-tracker'

const PTY = 'pty-1162'

function typed(...chunks: string[]): TerminalPersonDraftTracker {
  const tracker = new TerminalPersonDraftTracker()
  for (const chunk of chunks) {
    tracker.observe(PTY, chunk)
  }
  return tracker
}

describe('TerminalPersonDraftTracker (ORCA-1162)', () => {
  it('reports no draft for a PTY nobody typed into', () => {
    expect(new TerminalPersonDraftTracker().hasDraft(PTY)).toBe(false)
    expect(new TerminalPersonDraftTracker().hasDraft(null)).toBe(false)
  })

  it('holds typed text until Enter submits it', () => {
    expect(typed('h', 'i').hasDraft(PTY)).toBe(true)
    expect(typed('h', 'i', '\r').hasDraft(PTY)).toBe(false)
    expect(typed('ls -la\r').hasDraft(PTY)).toBe(false)
  })

  it('clears on Ctrl+C, plain or kitty-encoded', () => {
    expect(typed('draft', '\x03').hasDraft(PTY)).toBe(false)
    expect(typed('draft', '\x1b[99;5u').hasDraft(PTY)).toBe(false)
  })

  it('counts Backspace down to an empty prompt', () => {
    expect(typed('ab', '\x7f').hasDraft(PTY)).toBe(true)
    expect(typed('ab', '\x7f', '\x7f').hasDraft(PTY)).toBe(false)
    expect(typed('ab', '\x7f\x7f\x7f', 'c').hasDraft(PTY)).toBe(true)
  })

  it('reports that a held draft cleared, and only then', () => {
    const tracker = new TerminalPersonDraftTracker()
    expect(tracker.observe(PTY, 'a')).toBe(false)
    expect(tracker.observe(PTY, '\x7f')).toBe(true)
    expect(tracker.observe(PTY, '\r')).toBe(false)
  })

  it('stops counting Backspace once the cursor left the end of the line', () => {
    // "a", Home, Backspace leaves "a" in the prompt: nothing is left of the cursor.
    expect(typed('a', '\x1b[H', '\x7f').hasDraft(PTY)).toBe(true)
    expect(typed('a', '\x1b[D', '\x7f').hasDraft(PTY)).toBe(true)
    expect(typed('a', '\x01', '\x7f').hasDraft(PTY)).toBe(true)
    expect(typed('a', '\x1b[D', '\x7f', '\r').hasDraft(PTY)).toBe(false)
  })

  it('treats keys that can fill the prompt without typing as a draft', () => {
    expect(typed('\x1b[A').hasDraft(PTY)).toBe(true)
    expect(typed('\x1bOA').hasDraft(PTY)).toBe(true)
    expect(typed('\t').hasDraft(PTY)).toBe(true)
    expect(typed('\x16').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[A', '\x7f').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[A', '\r').hasDraft(PTY)).toBe(false)
  })

  it('ignores keys that leave an empty prompt empty', () => {
    // Escape, Shift+Tab, Left, focus reports, Ctrl+O and Ctrl+L.
    expect(
      typed('\x1b', '\x1b[Z', '\x1b[D', '\x1b[I', '\x1b[O', '\x0f', '\x0c').hasDraft(PTY)
    ).toBe(false)
  })

  it('ignores terminal replies the renderer sends for the application', () => {
    expect(
      typed(
        '\x1b[12;5R',
        '\x1b[?1;2c',
        '\x1b]11;rgb:1e1e/1e1e/1e1e\x1b\\',
        '\x1b]10;rgb:ffff/ffff/ffff\x07',
        '\x1b[?2026;2$y',
        '\x1b[?1u',
        '\x1b[<0;10;5M'
      ).hasDraft(PTY)
    ).toBe(false)
    // An X10 mouse report carries raw bytes that look like text.
    expect(typed('\x1b[M !!').hasDraft(PTY)).toBe(false)
  })

  it('counts a bracketed paste as text, Enter inside it included', () => {
    expect(typed('\x1b[200~line one\rline two\x1b[201~').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[200~split ', 'across\r chunks', '\x1b[201~').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[200~pasted\x1b[201~', '\r').hasDraft(PTY)).toBe(false)
  })

  it('reads a newline key as text, not a submit', () => {
    expect(typed('\x1b\r').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[13;2u').hasDraft(PTY)).toBe(true)
    expect(typed('\n').hasDraft(PTY)).toBe(true)
    expect(typed('a', '\x1b[13u').hasDraft(PTY)).toBe(false)
  })

  it('joins an escape sequence split across chunks', () => {
    // Without the join, "[A" would read as typed text after a lone Escape.
    expect(typed('\x1b[', 'D').hasDraft(PTY)).toBe(false)
    expect(typed('\x1b[2', '00~x\x1b[201~').hasDraft(PTY)).toBe(true)
  })

  it('counts a kitty-encoded printable key as text', () => {
    expect(typed('\x1b[97u').hasDraft(PTY)).toBe(true)
    expect(typed('\x1b[97;2u').hasDraft(PTY)).toBe(true)
  })

  it('bumps the edit sequence for keys that edit or submit, not for focus reports', () => {
    const tracker = new TerminalPersonDraftTracker()
    tracker.observe(PTY, '\x1b[I')
    tracker.observe(PTY, '\x1b')
    expect(tracker.editSeq(PTY)).toBe(0)
    tracker.observe(PTY, 'x')
    tracker.observe(PTY, '\r')
    tracker.observe(PTY, '\r')
    expect(tracker.editSeq(PTY)).toBe(3)
  })

  it('forgets a PTY at teardown', () => {
    const tracker = typed('draft')
    tracker.forget(PTY)
    expect(tracker.hasDraft(PTY)).toBe(false)
    expect(tracker.editSeq(PTY)).toBe(0)
  })
})
