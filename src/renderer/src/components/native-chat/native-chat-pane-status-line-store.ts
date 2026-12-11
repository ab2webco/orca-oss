import { useSyncExternalStore } from 'react'
import type { NativeChatPaneStatusLine } from '../../../../shared/native-chat-pane-status-line'

const lines = new Map<string, NativeChatPaneStatusLine>()
const listeners = new Set<() => void>()
let started = false

function apply(line: NativeChatPaneStatusLine): void {
  const current = lines.get(line.paneKey)
  if (current && current.updatedAt > line.updatedAt) {
    return
  }
  lines.set(line.paneKey, line)
  for (const listener of listeners) {
    listener()
  }
}

// Why lazy: only a mounted chat needs the feed, and tests without the preload bridge stay inert.
function start(): void {
  if (started) {
    return
  }
  const api = typeof window === 'undefined' ? undefined : window.api?.nativeChat
  if (!api?.onPaneStatusLine || !api.paneStatusLines) {
    return
  }
  started = true
  api.onPaneStatusLine(apply)
  void api
    .paneStatusLines()
    .then((snapshot) => snapshot.forEach(apply))
    .catch(() => {})
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useNativeChatPaneStatusLine(paneKey: string): NativeChatPaneStatusLine | null {
  return useSyncExternalStore(subscribe, () => lines.get(paneKey) ?? null)
}

export function resetNativeChatPaneStatusLinesForTests(): void {
  lines.clear()
  listeners.clear()
  started = false
}
