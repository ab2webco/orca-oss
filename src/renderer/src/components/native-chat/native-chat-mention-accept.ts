import type { RefObject } from 'react'
import { applyMentionSuggestion, type ComposerAutocomplete } from './native-chat-composer-state'

/** Completes the `@file` mention under the caret and puts the caret after it. */
export function acceptNativeChatMention(args: {
  autocomplete: ComposerAutocomplete
  draft: string
  caret: number
  textareaRef: RefObject<HTMLTextAreaElement | null>
  setDraft: (draft: string) => void
  setCaret: (caret: number) => void
}): void {
  if (args.autocomplete.mode !== 'mention') {
    return
  }
  const result = applyMentionSuggestion(args.draft, args.caret, args.autocomplete.query)
  args.setDraft(result.draft)
  args.setCaret(result.caret)
  const textarea = args.textareaRef.current
  textarea?.focus()
  requestAnimationFrame(() => textarea?.setSelectionRange(result.caret, result.caret))
}
