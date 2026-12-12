// ORCA-1718 stand-in: our build has no bots to @mention, so a chat's room adds nothing around it.
import type { ReactNode } from 'react'

export function BotChatRoom({
  children
}: {
  tabId: string
  /** The chat's session, as which its bots' chats are read (the chat itself is never listed). */
  sessionId?: string
  children: ReactNode
}): React.JSX.Element {
  return <>{children}</>
}
