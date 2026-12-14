// ORCA-1718 stand-in: our build offers no surface switch, so the menu gets no items.
export function AiVaultSessionSurfaceSwitchMenuItems(_props: {
  action: 'resume' | 'switch'
  menuKind: 'dropdown' | 'context'
  tooltipSide: 'left' | 'right'
  chatPending?: boolean
  onResumeInNewChat?: (event: Event) => void
  onResumeInNewCli?: (event: Event) => void
  cliPending?: boolean
}): null {
  return null
}
