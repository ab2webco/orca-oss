import type { TerminalTab as UpstreamTerminalTab } from './workspace-layout/terminal-tab-types'

export type {
  TerminalPaneSplitDirection,
  TerminalPaneLayoutNode,
  TerminalLayoutSnapshot
} from './workspace-layout/terminal-tab-types'

/** Upstream's tab; our own launched agent rides beside launchAgent, which keeps upstream's name for it. */
export type TerminalTab = UpstreamTerminalTab & { ownLaunchAgent?: 'claude-zai' }
