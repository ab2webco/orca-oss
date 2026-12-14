// Why: upstream v1.4.304's type covers ours, so our code and the copied chat code share it (ORCA-1718).
import type { TabContentType, Tab as UpstreamTab } from './workspace-layout/tab-groups/tab-types'

// ─── Tab Group Layout ───────────────────────────────────────────────
export type TabGroupSplitDirection = 'horizontal' | 'vertical'

export type TabGroupLayoutNode =
  | { type: 'leaf'; groupId: string }
  | {
      type: 'split'
      direction: TabGroupSplitDirection
      first: TabGroupLayoutNode
      second: TabGroupLayoutNode
      /** Flex ratio of the first child (0–1). Defaults to 0.5 if absent. */
      ratio?: number
    }

// ─── Unified Tab ────────────────────────────────────────────────────
export type { TabContentType }

export type WorkspaceVisibleTabType =
  | 'terminal'
  | 'editor'
  | 'browser'
  | 'simulator'
  | 'agent-session'
export type CtrlTabOrderMode = 'mru' | 'sequential'

// Why: upstream v1.4.304's Tab (executionHostId, agentSessionAgent, lastFocusedAt) plus our Default view flag (ORCA-1718).
export type Tab = UpstreamTab & {
  /** The user toggled this tab back to terminal; Default view: Chat never switches it again (ORCA-1687). */
  keepTerminalView?: boolean
}

export type TabGroup = {
  id: string
  worktreeId: string
  activeTabId: string | null
  tabOrder: string[] // canonical visual order of tab IDs
  /** Per-group MRU stack (oldest → most-recent at the tail). Drives which tab
   *  becomes active when the current active tab closes: we pop back to the
   *  previously-active tab instead of jumping to a visual neighbor. Scoped to
   *  the group so split panes keep independent histories. Optional because
   *  sessions persisted before this field was added still hydrate cleanly —
   *  hydration seeds from activeTabId. */
  recentTabIds?: string[]
}
