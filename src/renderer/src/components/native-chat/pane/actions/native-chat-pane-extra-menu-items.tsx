import { createContext, useContext, type ReactNode } from 'react'

// Our terminal-pane actions (Fork, Switch Account) that upstream's chat menu has no slot for.
const NativeChatPaneExtraMenuItemsContext = createContext<ReactNode>(null)

export const NativeChatPaneExtraMenuItemsProvider = NativeChatPaneExtraMenuItemsContext.Provider

export function useNativeChatPaneExtraMenuItems(): ReactNode {
  return useContext(NativeChatPaneExtraMenuItemsContext)
}
