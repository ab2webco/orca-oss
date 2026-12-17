// From upstream 1.4.309's NotificationCardStack, minus the height it publishes for its own toasts.
import { useEffect, useRef, type CSSProperties, type JSX, type ReactNode } from 'react'

// Ours: upstream's 2.5rem would cover the bottom-right terminal pane actions (24px) that sit on our 24px status bar.
const STACK_BOTTOM = '3.5rem'

// Why: overflow stays visible so card shadows and corner close buttons are not clipped; it scrolls only once it overflows.
const STACK_STYLE: CSSProperties = {
  bottom: STACK_BOTTOM,
  maxHeight: `calc(100vh - 2.5rem - ${STACK_BOTTOM})`
}

/** The bottom-right column every corner card shares; the first child sits lowest, 12px between cards. */
export function NotificationCardStack({ children }: { children: ReactNode }): JSX.Element {
  const stackRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stack = stackRef.current
    if (!stack) {
      return
    }
    const markOverflow = (): void => {
      stack.toggleAttribute('data-overflowing', stack.scrollHeight - stack.clientHeight > 1)
    }
    markOverflow()
    // Why each card too: once the box hits max-height, a growing card no longer resizes the box.
    const observer = new ResizeObserver(markOverflow)
    observer.observe(stack)
    for (const card of stack.children) {
      observer.observe(card)
    }
    const cardList = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element) {
            observer.observe(node)
          }
        }
        for (const node of record.removedNodes) {
          if (node instanceof Element) {
            observer.unobserve(node)
          }
        }
      }
      markOverflow()
    })
    cardList.observe(stack, { childList: true })
    window.addEventListener('resize', markOverflow)
    return () => {
      cardList.disconnect()
      observer.disconnect()
      window.removeEventListener('resize', markOverflow)
    }
  }, [])

  // Ours: z-40 as our corner cards had, under the floating-terminal trigger (z-[46]); 16px inset at every width, as before.
  return (
    <div
      ref={stackRef}
      style={STACK_STYLE}
      className="notification-card-stack pointer-events-none fixed right-0 z-40 flex w-[calc(360px_+_2rem)] max-w-full flex-col-reverse gap-3 overflow-visible px-4 scrollbar-sleek data-overflowing:overflow-y-auto data-overflowing:pt-3 [&>*]:pointer-events-auto [&>*]:relative [&>*]:z-[calc(10_-_sibling-index())] [&>*]:shrink-0 max-[480px]:left-0 max-[480px]:w-auto [&_[data-slot=card]]:border-(--notice-border) [&_[data-slot=card]]:shadow-notice"
    >
      {children}
    </div>
  )
}
