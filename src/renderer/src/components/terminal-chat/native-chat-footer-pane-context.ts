import { createContext, useContext } from 'react'

/** The pane whose context, quota and account the composer's details row shows at its end; null draws none. */
export const NativeChatFooterPaneContext = createContext<string | null>(null)

export function useNativeChatFooterPane(): string | null {
  return useContext(NativeChatFooterPaneContext)
}
