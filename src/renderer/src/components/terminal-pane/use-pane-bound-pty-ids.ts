import { useCallback, useState } from 'react'

export type PaneBoundPtyIds = Readonly<Record<number, string>>

export function withPaneBoundPty(
  bound: PaneBoundPtyIds,
  paneId: number,
  ptyId: string | null
): PaneBoundPtyIds {
  if (ptyId === null) {
    if (!(paneId in bound)) {
      return bound
    }
    const { [paneId]: _dropped, ...rest } = bound
    return rest
  }
  return bound[paneId] === ptyId ? bound : { ...bound, [paneId]: ptyId }
}

export function withoutExitedPanePty(
  bound: PaneBoundPtyIds,
  paneId: number,
  exitedPtyId: string
): PaneBoundPtyIds {
  return bound[paneId] === exitedPtyId ? withPaneBoundPty(bound, paneId, null) : bound
}

/**
 * The PTY each pane is bound to, as React state. Why: a transport's id lives in a ref, so a pane
 * that attaches after the last render (a restored tab after a reload) never reached the chat.
 */
export function usePaneBoundPtyIds(): {
  boundPtyIds: PaneBoundPtyIds
  notePaneBoundPty: (paneId: number, ptyId: string | null) => void
  notePanePtyExited: (paneId: number, exitedPtyId: string) => void
} {
  const [boundPtyIds, setBoundPtyIds] = useState<PaneBoundPtyIds>({})
  const notePaneBoundPty = useCallback((paneId: number, ptyId: string | null) => {
    setBoundPtyIds((bound) => withPaneBoundPty(bound, paneId, ptyId))
  }, [])
  const notePanePtyExited = useCallback((paneId: number, exitedPtyId: string) => {
    setBoundPtyIds((bound) => withoutExitedPanePty(bound, paneId, exitedPtyId))
  }, [])
  return { boundPtyIds, notePaneBoundPty, notePanePtyExited }
}
