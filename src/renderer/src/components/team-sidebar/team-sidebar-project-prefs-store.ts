import { useEffect } from 'react'
import { create } from 'zustand'
import {
  DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS,
  normalizeTeamSidebarProjectPrefs,
  type TeamSidebarProjectPrefs
} from '../../../../shared/team-sidebar-project-prefs'

type PrefsState = {
  prefs: TeamSidebarProjectPrefs
  /** 'unread' until the saved prefs load; a choice made before that still wins. */
  read: 'unread' | 'reading' | 'read'
}

export const useTeamSidebarProjectPrefsStore = create<PrefsState>(() => ({
  prefs: DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS,
  read: 'unread'
}))

function readSavedPrefs(): void {
  if (useTeamSidebarProjectPrefsStore.getState().read !== 'unread') {
    return
  }
  useTeamSidebarProjectPrefsStore.setState({ read: 'reading' })
  void window.api.ui
    .get()
    .then((ui) => {
      const saved = normalizeTeamSidebarProjectPrefs(ui?.teamSidebarProjects)
      useTeamSidebarProjectPrefsStore.setState((s) =>
        // Why: a click while the read was in flight is newer than the file.
        s.read === 'reading' && saved ? { prefs: saved, read: 'read' } : { read: 'read' }
      )
    })
    .catch(() => useTeamSidebarProjectPrefsStore.setState({ read: 'read' }))
}

/** Changes the Projects choices and saves them in the UI state, so a restart keeps them (ORCA-1757). */
export function updateTeamSidebarProjectPrefs(
  change: (prefs: TeamSidebarProjectPrefs) => TeamSidebarProjectPrefs
): void {
  const next = change(useTeamSidebarProjectPrefsStore.getState().prefs)
  useTeamSidebarProjectPrefsStore.setState({ prefs: next, read: 'read' })
  void window.api.ui.set({ teamSidebarProjects: next })
}

export function useTeamSidebarProjectPrefs(): TeamSidebarProjectPrefs {
  useEffect(readSavedPrefs, [])
  return useTeamSidebarProjectPrefsStore((s) => s.prefs)
}
