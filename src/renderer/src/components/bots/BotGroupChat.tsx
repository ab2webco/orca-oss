// ORCA-1718 stand-in: our build has no bot groups, so a group room tab draws nothing.
export function BotGroupChat(_props: {
  /** The room tab's entity: the group's id, or one of its threads'. */
  roomId: string
  tabId: string
  isVisible: boolean
  isFocusedGroup: boolean
}): React.JSX.Element | null {
  return null
}
