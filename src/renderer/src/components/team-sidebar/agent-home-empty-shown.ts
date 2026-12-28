import { useEffect } from 'react'
import { create } from 'zustand'

/** Leads whose Home shows its "No agents yet" block with the start action right now. */
type AgentHomeEmptyShown = { leads: ReadonlyMap<string, number> }

export const useAgentHomeEmptyShownStore = create<AgentHomeEmptyShown>(() => ({
  leads: new Map()
}))

function bump(leadKey: string, by: 1 | -1): void {
  useAgentHomeEmptyShownStore.setState(({ leads }) => {
    const next = new Map(leads)
    const count = (next.get(leadKey) ?? 0) + by
    if (count > 0) {
      next.set(leadKey, count)
    } else {
      next.delete(leadKey)
    }
    return { leads: next }
  })
}

/** Marks the lead's Home empty block as on screen while the calling component is mounted. */
export function useMarkAgentHomeEmptyShown(leadKey: string): void {
  useEffect(() => {
    bump(leadKey, 1)
    return () => bump(leadKey, -1)
  }, [leadKey])
}

export function useAgentHomeEmptyShown(leadKey: string): boolean {
  return useAgentHomeEmptyShownStore((s) => s.leads.has(leadKey))
}
