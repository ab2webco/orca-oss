import { create } from 'zustand'

type LeadStartPending = {
  /** When Start lead ran, by the workspace it ran in; gone once that workspace's lead reads live. */
  startedAt: Record<string, number>
  mark: (worktreeId: string) => void
  clear: (worktreeId: string) => void
}

// Why a store: the Start lead button, the left panel and onboarding all read one start (ORCA-1652).
export const useLeadStartPending = create<LeadStartPending>((set) => ({
  startedAt: {},
  mark: (worktreeId) => set((s) => ({ startedAt: { ...s.startedAt, [worktreeId]: Date.now() } })),
  clear: (worktreeId) =>
    set((s) => {
      const { [worktreeId]: _gone, ...rest } = s.startedAt
      return { startedAt: rest }
    })
}))
