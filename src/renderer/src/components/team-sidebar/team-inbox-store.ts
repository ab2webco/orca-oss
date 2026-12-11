import { create } from 'zustand'

/** Bandeja's sub-tabs: what waits for the person, the threads, and what was answered (ORCA-1652). */
export const TEAM_INBOX_TABS = ['pending', 'messages', 'answered'] as const
export type TeamInboxTab = (typeof TEAM_INBOX_TABS)[number]

export function isTeamInboxTab(value: string): value is TeamInboxTab {
  return (TEAM_INBOX_TABS as readonly string[]).includes(value)
}

type TeamInboxState = {
  tab: TeamInboxTab
  /** A thread a pointer elsewhere asked to open, by its ticket; null opens none. */
  thread: string | null
  show: (tab: TeamInboxTab, thread?: string | null) => void
}

// Why a module store: the lead Home, a member Home and the left panel all open Bandeja on a part of it.
export const useTeamInboxStore = create<TeamInboxState>((set) => ({
  tab: 'pending',
  thread: null,
  show: (tab, thread = null) => set({ tab, thread })
}))
