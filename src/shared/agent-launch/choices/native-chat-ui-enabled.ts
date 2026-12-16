/** Experimental > Chat UI: off means no launch path opens a chat, explicit "Start chat" included. */
export function nativeChatUiEnabled<T extends object>(settings: T | null | undefined): boolean {
  return (
    (settings as { experimentalNativeChat?: boolean } | null | undefined)
      ?.experimentalNativeChat === true
  )
}
