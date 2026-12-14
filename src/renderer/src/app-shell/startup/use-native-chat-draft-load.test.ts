// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useNativeChatDraftLoad } from './use-native-chat-draft-load'
import { setNativeChatComposerTargetSelection } from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { clearDraftMemoryForTests } from '@/components/native-chat/drafts/native-chat-composer-draft-memory'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '@/components/native-chat/drafts/native-chat-composer-draft-storage'
import { resetNativeChatComposerDraftPersistenceForTests } from '@/components/native-chat/drafts/native-chat-composer-draft-persistence'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { resetNativeChatComposerDraftLoadForTests } from '@/components/native-chat/drafts/native-chat-composer-draft-load'

beforeEach(() => {
  setNativeChatComposerDraftStorageForTests(createMemoryNativeChatComposerDraftStorage())
  resetNativeChatComposerDraftLoadForTests()
  Object.defineProperty(window, 'api', { configurable: true, value: { ui: {} } })
})

afterEach(() => {
  cleanup()
  clearDraftMemoryForTests()
  resetNativeChatComposerDraftPersistenceForTests()
  setNativeChatComposerDraftStorageForTests(null)
})

it('loads the saved drafts as the window starts, so a chat takes a model pick before anything is typed', async () => {
  const scope = structuredAgentSessionDraftScopeKey('chat-1')
  // Why first: the draft store refuses a pick until its drafts loaded, which dropped reopened chats' picks.
  expect(setNativeChatComposerTargetSelection(scope, undefined)).toBe(false)

  renderHook(() => useNativeChatDraftLoad())

  await waitFor(() => expect(setNativeChatComposerTargetSelection(scope, undefined)).toBe(true))
})
