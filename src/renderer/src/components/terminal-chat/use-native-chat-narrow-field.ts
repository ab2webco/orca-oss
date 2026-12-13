import { useEffect, useState, type RefObject } from 'react'

/** Below this width the full placeholder breaks mid-word, so the field shows the short one. */
export const NATIVE_CHAT_NARROW_FIELD_PX = 256

/** True while the composer field is narrower than {@link NATIVE_CHAT_NARROW_FIELD_PX}. */
export function useNativeChatNarrowField(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      setNarrow((entry?.contentRect.width ?? Infinity) < NATIVE_CHAT_NARROW_FIELD_PX)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return narrow
}
