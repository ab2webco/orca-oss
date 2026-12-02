import { describe, expect, it } from 'vitest'
import { isClaudePromptHeldByDialog } from './claude-prompt-held-dialog'

// The screen the lead read on m1 (ORCA-1363, Claude Code 2.1.334) while the brief sat unsent.
const HELD_SCREEN = [
  'Claude Code v2.1.334',
  '⏺ orca-game: its classic.SessionStart hook was skipped.',
  '❯',
  'Autocompact now defaults to 400k tokens',
  'Auto will now compact near 400k tokens instead of 1M.',
  '❯ Apply (all models)',
  '  Apply (Opus 5.5 only)',
  '  Keep 1M',
  'Waiting in the prompt: [Pasted text #1 +134 lines]',
  '↑/↓ to choose · Esc to close'
].join('\n')

describe('isClaudePromptHeldByDialog', () => {
  it('reads the autocompact dialog holding the pasted brief', () => {
    expect(isClaudePromptHeldByDialog(HELD_SCREEN)).toBe(true)
  })

  it('reads the countdown footer and the sends-when-closed wording', () => {
    const screen = [
      'Autocompact now defaults to 400k tokens',
      'Sends when this closes: fix the build',
      '',
      'Enter to confirm · Esc to close · Closes in 12s'
    ].join('\n')
    expect(isClaudePromptHeldByDialog(screen)).toBe(true)
  })

  it('does not read a dialog that holds no prompt text', () => {
    const screen = HELD_SCREEN.replace('Waiting in the prompt: [Pasted text #1 +134 lines]\n', '')
    expect(isClaudePromptHeldByDialog(screen)).toBe(false)
  })

  it('does not read a closed dialog left above the composer in the tail', () => {
    const screen = [
      HELD_SCREEN,
      '⏺ Auto now compacts near 400k tokens · /autocompact 1m to opt out',
      '❯ [Pasted text #1 +134 lines]',
      '? for shortcuts'
    ].join('\n')
    expect(isClaudePromptHeldByDialog(screen)).toBe(false)
  })

  it('does not read a held line far above an unrelated Esc hint', () => {
    const screen = [
      'Waiting in the prompt: something',
      'line',
      'line',
      'line',
      'Esc to close'
    ].join('\n')
    expect(isClaudePromptHeldByDialog(screen)).toBe(false)
  })
})
