export function getSettingsScrollTarget(
  sectionId: string,
  container?: HTMLElement | null
): HTMLElement | null {
  return (
    container?.querySelector<HTMLElement>(`[data-settings-section="${CSS.escape(sectionId)}"]`) ??
    document.getElementById(sectionId)
  )
}

export function scrollSubsectionIntoView(targetId: string, container?: HTMLElement | null): void {
  // Why: the pane is swapped in wholesale, so a subsection deep link only nudges inner scroll when the pane exceeds the viewport.
  const target = getSettingsScrollTarget(targetId, container)
  if (!target) {
    return
  }
  // Why opt-in: most deep links open a pane or modal that owns focus itself.
  if (target.hasAttribute('data-settings-focus-on-open')) {
    target.focus({ preventScroll: true })
  }
  if (!container) {
    target.scrollIntoView({ block: 'start' })
    return
  }
  const containerRect = container.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  const targetTop = targetRect.top - containerRect.top + container.scrollTop
  const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight)
  container.scrollTo({ top: Math.min(Math.max(0, targetTop - 16), maxScrollTop) })
}

export function cancelSubsectionScrollFrame(frameRef: { current: number | null }): void {
  if (frameRef.current !== null) {
    cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }
}

/**
 * Scrolls to the subsection now and once more next frame, for panes that grow while they hydrate.
 * The second pass yields when anything scrolled the pane in between (ORCA-1528): a late frame must
 * not pull a row from under the pointer of someone who already scrolled to it.
 */
export function scrollSubsectionIntoViewTwice(
  targetId: string,
  getContainer: () => HTMLElement | null,
  frameRef: { current: number | null }
): void {
  scrollSubsectionIntoView(targetId, getContainer())
  const landedTop = getContainer()?.scrollTop
  cancelSubsectionScrollFrame(frameRef)
  let completed = false
  let frameId: number | undefined
  frameId = requestAnimationFrame(() => {
    completed = true
    if (frameRef.current === frameId) {
      frameRef.current = null
    }
    const container = getContainer()
    if (container && container.scrollTop !== landedTop) {
      return
    }
    scrollSubsectionIntoView(targetId, container)
  })
  if (!completed) {
    frameRef.current = frameId
  }
}
