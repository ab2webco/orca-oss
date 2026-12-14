import { createContext, useContext } from 'react'

/** Opens Claude's past conversations in a terminal-backed chat; null where the chat has none. */
export const NativeChatHistoryActionContext = createContext<(() => void) | null>(null)

export function useNativeChatHistoryAction(): (() => void) | null {
  return useContext(NativeChatHistoryActionContext)
}
