import type { TerminalPaneLayoutNode } from '../../shared/terminal-tab-types'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'
import { retireTerminalSurfaceFromPersistence } from './mobile-session-terminal-persistence-retirement'

function collectLeafIds(node: TerminalPaneLayoutNode | null | undefined, ids: string[]): void {
  if (!node) {
    return
  }
  if (node.type === 'leaf') {
    ids.push(node.leafId)
    return
  }
  collectLeafIds(node.first, ids)
  collectLeafIds(node.second, ids)
}

/**
 * Retires every persisted leaf of a tab someone explicitly closed.
 * Why: retirement otherwise rides on a PTY exit, so a tab whose PTY was already dead
 * kept its host membership and the next load restored it (ORCA-1783).
 */
export function retireClosedTerminalTabFromPersistence(
  session: WorkspaceSessionState,
  tabId: string
): WorkspaceSessionState {
  const worktreeId = Object.keys(session.tabsByWorktree).find((candidate) =>
    session.tabsByWorktree[candidate]?.some((tab) => tab.id === tabId)
  )
  if (!worktreeId) {
    return session
  }
  const tab = session.tabsByWorktree[worktreeId]!.find((candidate) => candidate.id === tabId)!
  const layout = session.terminalLayoutsByTabId[tabId]
  const leafIds: string[] = []
  collectLeafIds(layout?.root, leafIds)
  if (leafIds.length === 0) {
    // Why: a layoutless legacy tab retires as its one final surface, matched by the tab's PTY.
    return tab.ptyId
      ? retireTerminalSurfaceFromPersistence(session, {
          worktreeId,
          parentTabId: tabId,
          leafId: tabId,
          ptyId: tab.ptyId
        })
      : session
  }
  let next = session
  for (const leafId of leafIds) {
    next = retireTerminalSurfaceFromPersistence(next, {
      worktreeId,
      parentTabId: tabId,
      leafId,
      ptyId: layout?.ptyIdsByLeafId?.[leafId] ?? ''
    })
  }
  return next
}
