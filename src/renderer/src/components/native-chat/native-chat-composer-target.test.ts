import { describe, expect, it } from 'vitest'
import {
  formatNativeChatFileReference,
  nativeChatComposerPlaceholder
} from './native-chat-composer-target'

describe('formatNativeChatFileReference', () => {
  it('leaves a path without whitespace bare', () => {
    expect(formatNativeChatFileReference('C:\\repo\\a.ts')).toBe('@C:\\repo\\a.ts')
  })

  it('quotes a spaced Windows path without touching its interior backslashes', () => {
    expect(formatNativeChatFileReference('C:\\my repo\\a.ts')).toBe('@"C:\\my repo\\a.ts"')
  })

  it('doubles a trailing backslash so the reference keeps its closing quote', () => {
    expect(formatNativeChatFileReference('C:\\my repo\\')).toBe('@"C:\\my repo\\\\"')
  })
})

// Why (ORCA-1687): the owner could not find how to send a slash command; the placeholder says it, as upstream's does.
describe('nativeChatComposerPlaceholder', () => {
  it('names @ for files and / for commands when the chat can send', () => {
    expect(nativeChatComposerPlaceholder(true, true)).toBe(
      'Ask anything, @ to reference files, / for commands'
    )
  })

  it('shortens to a phrase that fits a narrow chat instead of breaking a word', () => {
    expect(nativeChatComposerPlaceholder(true, true, true)).toBe('Ask anything')
    expect(nativeChatComposerPlaceholder(false, true, true)).toContain('No live terminal')
  })
})
