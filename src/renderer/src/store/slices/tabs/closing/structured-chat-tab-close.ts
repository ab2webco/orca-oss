// ORCA-1718 adaptation: the agent-session branch of upstream v1.4.309's closeUnifiedTab (tabs-close-actions.ts),
// without the main-owned layout reopen, which our builds never enable.
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AppState } from '../../../types'
import { beginStructuredAgentSessionTabClose } from '@/runtime/native-chat/tab-retirement/structured-agent-session-tab-retirement'
import {
  hasStructuredAgentSessionLaunchCancellationTombstone,
  shouldRetainStructuredAgentSessionLaunchTab
} from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { clearWebSessionFocusIntentIfMatches } from '@/runtime/web-session-tabs-sync/navigation/web-session-focus-intent'
import { retireStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import {
  structuredAgentSessionFocusOwner,
  structuredAgentSessionTargetForTab
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'

/** Stops a closed chat tab's session on its host, so the host stops listing a chat no window shows. */
export function retireClosedStructuredChatTab(state: AppState, tab: Tab, worktreeId: string): void {
  const provisional =
    shouldRetainStructuredAgentSessionLaunchTab(worktreeId, tab.entityId) ||
    hasStructuredAgentSessionLaunchCancellationTombstone(worktreeId, tab.entityId)
  const target = structuredAgentSessionTargetForTab(state, tab)
  if (!tab.executionHostId || !target) {
    retireStructuredAgentSessionReadOwner(tab.entityId, null, tab.executionHostId ?? '')
  }
  if (!target) {
    // Closing still removes the tab; no host can be named to stop its chat on.
    console.warn('[structured-agent-session] close found no owning host', tab.entityId)
    return
  }
  if (provisional) {
    clearWebSessionFocusIntentIfMatches(
      structuredAgentSessionFocusOwner(target),
      worktreeId,
      `agent-session:${tab.entityId}`
    )
  }
  beginStructuredAgentSessionTabClose({
    target,
    worktreeId,
    sessionId: tab.entityId,
    tabId: tab.id,
    provisional,
    layoutOwner: state
  })
}
