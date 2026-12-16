import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { resolveAgentDefaultSurface } from '../../../../shared/agent-default-surface'
import { useSidebarTeamRosterStore } from '../sidebar/sidebar-team-roster'
import { teamTabIdsToShowAsChat, type TeamChatViewRef } from './team-chat-view-mode'

// Why once per tab: Orca itself drops a pane back to terminal when its agent exits, and that must stick.
const switchedThisSession = new Set<string>()

/** Switches the given team panes to chat when Default view is Chat; returns how many switched. */
export function showTeamPanesAsChat(refs: readonly TeamChatViewRef[]): number {
  const state = useAppStore.getState()
  const ids = teamTabIdsToShowAsChat(state, refs, switchedThisSession)
  for (const id of ids) {
    switchedThisSession.add(id)
    state.setTabViewMode(id, 'chat')
  }
  return ids.length
}

/** Keeps the lead's and members' open tabs in chat while Default view is Chat (ORCA-1687). */
export function TeamChatViewModeSync(): null {
  const model = useSidebarTeamRosterStore((s) => s.model)
  const on = useAppStore(
    (s) =>
      s.settings?.experimentalNativeChat === true &&
      resolveAgentDefaultSurface(s.settings) === 'chat'
  )
  const unifiedTabs = useAppStore((s) => s.unifiedTabsByWorktree)
  const terminalTabs = useAppStore((s) => s.tabsByWorktree)
  useEffect(() => {
    if (!on) {
      // Why clear: turning Default view to Chat again switches every pane Orca dropped back since.
      switchedThisSession.clear()
      return
    }
    if (model) {
      showTeamPanesAsChat([model.lead, ...model.members])
    }
  }, [on, model, unifiedTabs, terminalTabs])
  return null
}
