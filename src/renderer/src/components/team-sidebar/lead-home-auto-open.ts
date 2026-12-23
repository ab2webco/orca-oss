import { useAppStore } from '@/store'
import { rightSidebarWouldOverlay } from '@/components/right-sidebar/right-sidebar-width'
import { isAgentRightSidebarTab } from '@/store/agent-right-sidebar-tab'
import { teamPanelLeadNow } from '@/components/team-panel/use-team-panel-model'
import { refreshGameLeadHandles } from '@/components/team-panel/game-lead-handles'
import { useTeamSidebarStore } from './team-sidebar-store'
import { refreshTeamSidebarLeads } from './use-team-sidebar-leads'

// Why one-shot: a team project opens on its lead's Home, but once the person picks a tab, or Orca applied it, it never forces it again.
// Why the old key: a profile that already had its Team default keeps it as done (ORCA-1414).
const DEFAULTED_KEY = '_rightSidebarTeamTabDefaulted'
let defaulted: boolean | null = null

/** Whether the Team tab default was applied or the person already picked a tab; read once per session. */
export async function readTeamTabDefaulted(): Promise<boolean> {
  if (defaulted === null) {
    const ui = await window.api.ui.get().catch(() => null)
    defaulted ??= ui?.[DEFAULTED_KEY] === true
  }
  return defaulted
}

export function markTeamTabDefaulted(): void {
  if (defaulted === true) {
    return
  }
  defaulted = true
  void window.api.ui.set({ [DEFAULTED_KEY]: true }).catch(() => undefined)
}

/** Tests reset the session memory between cases. */
export function resetTeamTabDefaultedForTests(): void {
  defaulted = null
}

function showsWorktreeProject(worktreeId: string): boolean {
  const state = useAppStore.getState()
  const active = state.activeWorktreeId
  if (!active) {
    return false
  }
  if (active === worktreeId) {
    return true
  }
  const repoId = state.getKnownWorktreeById(worktreeId)?.repoId
  return repoId !== undefined && state.getKnownWorktreeById(active)?.repoId === repoId
}

/** Points the right sidebar at the lead's Home without moving the center off the shown worktree. */
export function showLeadHome(worktreeId: string): void {
  const lead = teamPanelLeadNow()
  const store = useTeamSidebarStore.getState()
  store.select({
    kind: 'lead',
    paneKey: lead?.paneKey ?? '',
    worktreeId: lead?.worktreeId ?? worktreeId
  })
  store.anchor(useAppStore.getState().activeWorktreeId)
  useAppStore.getState().setRightSidebarTab('agent')
}

/** A lead start opens the right sidebar on the lead's Home where its project is shown; terminal focus stays put. */
export function openLeadHomeOnLeadStart(worktreeId: string): void {
  if (!showsWorktreeProject(worktreeId)) {
    return
  }
  const state = useAppStore.getState()
  // Why: a selected agent's Home or Connectors is the person's pick, and a lead start must not take it.
  if (isAgentRightSidebarTab(state.rightSidebarTab)) {
    return
  }
  // Why: an overlaid sidebar would cover the left sidebar and content the person is using.
  if (
    !state.rightSidebarOpen &&
    rightSidebarWouldOverlay({
      windowWidth: window.innerWidth,
      sidebarOpen: state.sidebarOpen,
      sidebarWidth: state.sidebarWidth,
      rightSidebarWidth: state.rightSidebarWidth,
      activityBarPosition: state.activityBarPosition
    })
  ) {
    return
  }
  showLeadHome(worktreeId)
  state.setRightSidebarOpen(true)
  markTeamTabDefaulted()
}

/** A lead started here or on a paired host: crowns, the one list's leads and All teams read it now. */
export function noteLeadStarted(worktreeId: string): void {
  refreshGameLeadHandles()
  // Why not the 30 s poll: another host's lead would read as the one it replaced until then.
  refreshTeamSidebarLeads()
  openLeadHomeOnLeadStart(worktreeId)
}
