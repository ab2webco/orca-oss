import { createContext, useContext } from 'react'

/** The chat pane's terminal screen, for the dialogs only the screen shows (ORCA-1734). */
export const NativeChatTerminalScreenContext = createContext<(() => string | null) | undefined>(
  undefined
)

export function useNativeChatTerminalScreen(): (() => string | null) | undefined {
  return useContext(NativeChatTerminalScreenContext)
}
