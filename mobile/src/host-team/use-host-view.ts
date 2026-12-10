import { useCallback, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { HostView } from './HostViewSegments'

const HOST_VIEW_PREFIX = 'orca:hostView:'

export const hostViewOf = (raw: unknown): HostView | null =>
  raw === 'team' || raw === 'workspaces' ? raw : null

/** The host screen's view: a route's `view` wins, else the person's last pick on this host, else Team. */
export function useHostView(
  hostId: string | undefined,
  routeView: string | undefined
): [HostView, (view: HostView) => void] {
  const [view, setView] = useState<HostView>(hostViewOf(routeView) ?? 'team')
  useEffect(() => {
    const routed = hostViewOf(routeView)
    if (routed) {
      setView(routed)
      return
    }
    if (!hostId) {
      return
    }
    let stale = false
    void AsyncStorage.getItem(HOST_VIEW_PREFIX + hostId)
      .then((raw) => {
        const saved = hostViewOf(raw)
        if (!stale && saved) {
          setView(saved)
        }
      })
      // Why ignore: an unreadable choice falls back to Team, the host's first view.
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [hostId, routeView])
  const pick = useCallback(
    (next: HostView) => {
      setView(next)
      if (hostId) {
        void AsyncStorage.setItem(HOST_VIEW_PREFIX + hostId, next).catch(() => {})
      }
    },
    [hostId]
  )
  return [view, pick]
}
