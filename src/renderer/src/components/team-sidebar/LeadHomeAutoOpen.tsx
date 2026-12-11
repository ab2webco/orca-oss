import { useEffect } from 'react'
import { isAgentRightSidebarTab } from '@/store/agent-right-sidebar-tab'
import { useAppStore } from '@/store'
import { useTeamPanelKind } from '@/components/team-panel/use-team-panel-model'
import { refreshGameLeadHandles } from '@/components/team-panel/game-lead-handles'
import {
  markTeamTabDefaulted,
  openLeadHomeOnLeadStart,
  readTeamTabDefaulted,
  showLeadHome
} from './lead-home-auto-open'

/** Opens the lead's Home on a lead start, and makes it the first tab a team project shows (ORCA-1414). */
export function LeadHomeAutoOpen(): null {
  const kind = useTeamPanelKind()
  const ready = useAppStore((s) => s.persistedUIReady)

  useEffect(
    () =>
      window.api.runtime.onGameLeadStarted?.((worktreeId) => {
        refreshGameLeadHandles()
        openLeadHomeOnLeadStart(worktreeId)
      }),
    []
  )

  // Why any change after hydration: a click, a shortcut or a flow that moved the tab is a tab chosen.
  useEffect(
    () =>
      useAppStore.subscribe((next, prev) => {
        if (prev.persistedUIReady && next.rightSidebarTab !== prev.rightSidebarTab) {
          markTeamTabDefaulted()
        }
      }),
    []
  )

  useEffect(() => {
    if (!ready || kind !== 'team') {
      return
    }
    let disposed = false
    void readTeamTabDefaulted().then((done) => {
      if (disposed || done || isAgentRightSidebarTab(useAppStore.getState().rightSidebarTab)) {
        return
      }
      const worktreeId = useAppStore.getState().activeWorktreeId
      if (!worktreeId) {
        return
      }
      // Why not open the sidebar: a closed one is the person's choice; it shows the Home when reopened.
      showLeadHome(worktreeId)
      markTeamTabDefaulted()
    })
    return () => {
      disposed = true
    }
  }, [ready, kind])

  return null
}
