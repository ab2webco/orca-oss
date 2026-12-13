// ORCA-1718 stand-in: upstream's composer send hook only; its dictation-queued send lives in upstream's DictationController, which we do not mount.
import { useInsertionEffect, useRef, useState, type RefObject } from 'react'

type ComposerSendQueue = (root: HTMLElement, send: () => void) => boolean
// Why: upstream's DictationController sets this; ours dictates into the composer as text, so it stays null.
const composerSendQueue: ComposerSendQueue | null = null

/**
 * A composer's Send: while it's being dictated into, it waits for the last words to land and render,
 * then sends them too.
 */
export function useSendAfterDictation<Intent>(
  root: RefObject<HTMLElement | null>,
  sendMessage: (intent?: Intent) => void
): (intent?: Intent) => void {
  const pendingRef = useRef<{ intent?: Intent } | null>(null)
  const [landedTick, setLandedTick] = useState(0)
  // Why insertion: a chat hidden by Activity still commits this render but runs no other effects until shown; use-dictation-queued-send.test.tsx guards this across React upgrades.
  useInsertionEffect(() => {
    const pending = pendingRef.current
    pendingRef.current = null
    if (pending) {
      // The send updates state, which an insertion effect may not.
      queueMicrotask(() => sendMessage(pending.intent))
    }
  }, [landedTick, sendMessage])
  return (intent) => {
    const queue = (): void => {
      pendingRef.current = { intent }
      setLandedTick((tick) => tick + 1)
    }
    if (!root.current || !composerSendQueue?.(root.current, queue)) {
      sendMessage(intent)
    }
  }
}
