let stopWaiting: (() => void) | null = null

/**
 * Focuses the first answer in this lead's Bandeja, however long it takes to mount; calls `onNone`
 * only when its questions and threads are read and none waits (ORCA-1828).
 */
export function focusFirstLeadQuestion(leadWorktreeId: string, onNone: () => void): void {
  stopWaiting?.()
  const partSelector = `[data-team-inbox-part="pending"][data-team-inbox-lead="${CSS.escape(leadWorktreeId)}"]`
  const settle = (): void => {
    const part = document.querySelector(partSelector)
    if (!part) {
      return
    }
    const read = part.getAttribute('data-team-inbox-read') === 'done'
    // Why marked, not the first button: a question's link context renders as a button before its options.
    // Why only cards while reading: agent cards come first and owner cards appear once read, but a
    // thread's reply row ranks after an owner question that may still be on its way.
    const first = part.querySelector<HTMLElement>(
      read
        ? '[data-needs-you] [data-question-answer]'
        : '[data-needs-you="true"] [data-question-answer]'
    )
    if (first) {
      stop()
      first.focus()
    } else if (read) {
      stop()
      onNone()
    }
  }
  const observer = new MutationObserver(settle)
  // Why no time cap: once the person clicks or types, a late Bandeja must not pull the focus away, and until then it may.
  const onMove = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.repeat)) {
      stop()
    }
  }
  function stop(): void {
    observer.disconnect()
    window.removeEventListener('pointerdown', onMove, true)
    window.removeEventListener('keydown', onMove, true)
    if (stopWaiting === stop) {
      stopWaiting = null
    }
  }
  stopWaiting = stop
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-team-inbox-read']
  })
  window.addEventListener('pointerdown', onMove, true)
  window.addEventListener('keydown', onMove, true)
  settle()
}
