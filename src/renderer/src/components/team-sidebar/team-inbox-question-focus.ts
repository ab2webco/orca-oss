// Why a cap: a Bandeja that never reads its questions must not take the focus long after the press.
const WAIT_CAP_MS = 15_000

let stopWaiting: (() => void) | null = null

/**
 * Focuses the first answer in this lead's Bandeja once its questions are read, however long it takes to
 * mount; calls `onNone` only when that read Bandeja holds no question (ORCA-1828).
 */
export function focusFirstLeadQuestion(leadWorktreeId: string, onNone: () => void): void {
  stopWaiting?.()
  const partSelector = `[data-team-inbox-part="pending"][data-team-inbox-lead="${CSS.escape(leadWorktreeId)}"][data-team-inbox-read="done"]`
  const settle = (): void => {
    const part = document.querySelector(partSelector)
    if (!part) {
      return
    }
    stop()
    const first = part.querySelector<HTMLElement>('[data-needs-you="true"] button')
    if (first) {
      first.focus()
    } else {
      onNone()
    }
  }
  const observer = new MutationObserver(settle)
  const timer = window.setTimeout(() => stop(), WAIT_CAP_MS)
  // Why: once the person clicks or types elsewhere, a late Bandeja must not pull the focus away.
  const onMove = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.repeat)) {
      stop()
    }
  }
  function stop(): void {
    observer.disconnect()
    window.clearTimeout(timer)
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
