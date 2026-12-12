import { describe, expect, it } from 'vitest'
import { nativeChatModelDuplicateNameDetails } from './native-chat-model-duplicate-names'
import {
  nativeChatModelSearchIndex,
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from './native-chat-model-search'

describe('nativeChatModelSearchMatcher', () => {
  it('reads separators alike inside a word but keeps version digits apart', () => {
    const text = nativeChatModelSearchText(['claude-opus-4-5', 'Opus 4.5'])
    expect(nativeChatModelSearchMatcher('opus 4.5')?.(text)).toBe(true)
    expect(nativeChatModelSearchMatcher('opus45')?.(text)).toBe(false)
    expect(nativeChatModelSearchMatcher('claude/opus')?.(text)).toBe(true)
  })

  it('needs every word, never matches across two fields, and is null when empty', () => {
    const text = nativeChatModelSearchText(['opus', 'Best for everyday'])
    expect(nativeChatModelSearchMatcher('opus everyday')?.(text)).toBe(true)
    expect(nativeChatModelSearchMatcher('opus sonnet')?.(text)).toBe(false)
    expect(nativeChatModelSearchMatcher('opusbest')?.(text)).toBe(false)
    expect(nativeChatModelSearchMatcher('  ')).toBeNull()
    expect(nativeChatModelSearchMatcher('/')).toBeNull()
  })

  it('indexes a list once and reuses it until the list changes', () => {
    const choices = [{ value: 'opus', label: 'Opus', description: 'Everyday' }]
    const first = nativeChatModelSearchIndex(choices, (choice) => choice.label)
    expect(nativeChatModelSearchIndex(choices, (choice) => choice.label)).toBe(first)
    expect(first.get('opus')).toBe(nativeChatModelSearchText(['opus', 'Opus', 'Everyday']))
  })
})

describe('nativeChatModelDuplicateNameDetails', () => {
  it('tells apart rows sharing a name by description, else id', () => {
    const details = nativeChatModelDuplicateNameDetails(
      [
        { value: 'a/opus', label: 'Opus', description: 'Anthropic' },
        { value: 'b/opus', label: 'Opus' },
        { value: 'sonnet', label: 'Sonnet' }
      ],
      (choice) => choice.label
    )
    expect([...details]).toEqual([
      ['a/opus', 'Anthropic'],
      ['b/opus', 'b/opus']
    ])
  })
})
