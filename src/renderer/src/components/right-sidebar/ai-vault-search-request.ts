import { useEffect } from 'react'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome-types'

// Why: upstream's chat /resume opens a history dialog; ours opens the AI Vault tab on the search.
let pendingQuery: string | null = null
const listeners = new Set<(query: string) => void>()

export function requestAiVaultSearch(query: string): void {
  pendingQuery = query
  for (const listener of listeners) {
    listener(query)
  }
}

/** The chat's `/resume [search]`, routed from upstream's 'agent-session-history' modal. */
export function openAgentSessionHistoryInAiVault(
  state: {
    setRightSidebarTab: (tab: ActiveRightSidebarTab) => void
    setRightSidebarOpen: (open: boolean) => void
  },
  data: Record<string, unknown>
): void {
  state.setRightSidebarTab('vault')
  state.setRightSidebarOpen(true)
  requestAiVaultSearch(typeof data.initialQuery === 'string' ? data.initialQuery : '')
}

/** Applies a requested search once, whether the panel was open or mounts after the request. */
export function useAiVaultSearchRequests(setQuery: (query: string) => void): void {
  useEffect(() => {
    const apply = (query: string): void => {
      pendingQuery = null
      setQuery(query)
    }
    if (pendingQuery !== null) {
      apply(pendingQuery)
    }
    listeners.add(apply)
    return () => {
      listeners.delete(apply)
    }
  }, [setQuery])
}
