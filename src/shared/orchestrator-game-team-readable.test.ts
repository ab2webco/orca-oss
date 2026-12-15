import { describe, expect, it } from 'vitest'
import { gameTeamReadableText, isGameTeamInternalSubject } from './orchestrator-game-team-readable'

describe('gameTeamReadableText (ORCA-1754)', () => {
  it('drops commit SHAs and the word that pointed at them', () => {
    expect(gameTeamReadableText('Pushed the fix at 7e6cbafcb30, CI is green.')).toBe(
      'Pushed the fix, CI is green.'
    )
    expect(gameTeamReadableText('PR #1921 (7e6cbafcb30) is green')).toBe('PR #1921 is green')
    expect(gameTeamReadableText('head `05b22173b22` merged')).toBe('merged')
  })

  it('cuts a repo path to its file name', () => {
    expect(
      gameTeamReadableText('Changed src/renderer/src/components/GameTeamThreadView.tsx:120 only')
    ).toBe('Changed GameTeamThreadView.tsx only')
  })

  it('keeps links, code blocks, list nesting, numbers and words made of hex letters', () => {
    const text = [
      'See https://github.com/o/r/commit/7e6cbafcb30 and [PR](https://x.y/a/b.ts)',
      '- item',
      '  - nested 1234567 deadbeef',
      '```',
      'git show 7e6cbafcb30 src/a/b.ts',
      '```'
    ].join('\n')
    expect(gameTeamReadableText(text)).toBe(text)
  })
})

describe('isGameTeamInternalSubject (ORCA-1754)', () => {
  it('flags reply lines, SHAs and paths, not a plain title', () => {
    expect(isGameTeamInternalSubject('Re: Owner in the Team thread: hi')).toBe(true)
    expect(isGameTeamInternalSubject('Fixed at 7e6cbafcb30')).toBe(true)
    expect(isGameTeamInternalSubject('Edit docs/STYLEGUIDE.md')).toBe(true)
    expect(isGameTeamInternalSubject('Daily summary')).toBe(false)
  })
})
