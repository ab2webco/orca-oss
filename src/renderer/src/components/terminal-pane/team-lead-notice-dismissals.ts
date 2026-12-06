import { useSyncExternalStore } from 'react'

// Why in memory: a dismissal holds for this app session only, so a restart shows the team again.
const dismissed = new Set<string>()
const listeners = new Set<() => void>()

export function dismissTeamLeadNotice(projectKey: string): void {
  if (dismissed.has(projectKey)) {
    return
  }
  dismissed.add(projectKey)
  for (const listener of listeners) {
    listener()
  }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the person dismissed the team notice for this project during this app session. */
export function useTeamLeadNoticeDismissed(projectKey: string | null): boolean {
  return useSyncExternalStore(subscribe, () => projectKey !== null && dismissed.has(projectKey))
}

export function resetTeamLeadNoticeDismissalsForTests(): void {
  dismissed.clear()
}
