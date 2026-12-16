import type { AppState } from '@/store/types'
import { getConnectionIdFromState } from '@/lib/connection-context'
import { isNativeChatTranscriptLocalReadable } from '@/lib/native-chat-transcript-readability'
import { canToggleNativeChat } from '../terminal-chat/native-chat-availability'
import { findTerminalHandleTarget } from '../terminal-pane/terminal-handle-links'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import { resolveAgentDefaultSurface } from '../../../../shared/agent-default-surface'
import type { TeamSessionRef } from '../../../../shared/team-panel-model-types'

export type TeamChatViewRef = TeamSessionRef & { agentType?: string | null }

type TerminalTarget = { worktreeId: string; terminalTabId: string }

function terminalTargetOf(ref: TeamChatViewRef, state: AppState): TerminalTarget | null {
  if (ref.host.kind === 'remote') {
    // Why the handle: a paired host's pane key names its own tab, mirrored here under another id.
    if (!ref.host.environmentId || !ref.terminalHandle) {
      return null
    }
    const found = findTerminalHandleTarget(ref.terminalHandle, state, ref.host.environmentId)
    return found ? { worktreeId: found.worktreeId, terminalTabId: found.tabId } : null
  }
  const pane = parsePaneKey(ref.paneKey)
  return pane && ref.worktreeId ? { worktreeId: ref.worktreeId, terminalTabId: pane.tabId } : null
}

/**
 * The unified tab ids of team panes to switch to chat now that Default view is Chat (ORCA-1687).
 * A tab the user toggled back to terminal keeps it; `skip` holds tabs already switched this session.
 */
export function teamTabIdsToShowAsChat(
  state: AppState,
  refs: readonly TeamChatViewRef[],
  skip: ReadonlySet<string> = new Set()
): string[] {
  if (
    state.settings?.experimentalNativeChat !== true ||
    resolveAgentDefaultSurface(state.settings) !== 'chat'
  ) {
    return []
  }
  const ids: string[] = []
  for (const ref of refs) {
    const target = terminalTargetOf(ref, state)
    if (!target) {
      continue
    }
    const tab = (state.unifiedTabsByWorktree[target.worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === target.terminalTabId
    )
    if (!tab || tab.viewMode === 'chat' || tab.keepTerminalView === true || skip.has(tab.id)) {
      continue
    }
    const terminalTab = (state.tabsByWorktree[target.worktreeId] ?? []).find(
      (one) => one.id === target.terminalTabId
    )
    const eligible = canToggleNativeChat({
      experimentalNativeChatEnabled: true,
      contentType: 'terminal',
      launchAgent: terminalTab?.launchAgent ?? null,
      detectedAgent:
        state.agentStatusByPaneKey.get(ref.paneKey)?.agentType ?? ref.agentType ?? null,
      nativeChatTranscriptIsLocalReadable: isNativeChatTranscriptLocalReadable(
        getConnectionIdFromState(state, target.worktreeId)
      )
    })
    if (eligible && !ids.includes(tab.id)) {
      ids.push(tab.id)
    }
  }
  return ids
}
